const vscode = acquireVsCodeApi();

const outline     = document.getElementById( 'outline' );
const contextMenu = document.createElement( 'div' );

const implementationDetailsButton = document.getElementById( 'implementation-details' );
const expandAll                   = document.getElementById( 'expand-all' );
const collapseAll                 = document.getElementById( 'collapse-all' );
const nextMatch                   = document.getElementById( 'next-match' );
const previousMatch               = document.getElementById( 'previous-match' );

const filterHistoryButton  = document.getElementById( 'filter-history' );
const search               = document.getElementById( 'search' );
const clear                = document.getElementById( 'clear-search' );
const fuzzySearch          = document.getElementById( 'fuzzy-search' );
const regexSearch          = document.getElementById( 'regex-search' );
const includeDetailsButton = document.getElementById( 'include-details' );

const historyPopup           = document.getElementById( 'history-popup' );
const clearHistoryButton     = document.getElementById( 'clear-history' );
const historyList            = document.getElementById( 'history-list' );
const historyLimitInput      = document.getElementById( 'history-limit' );
const historyEnabledCheckbox = document.getElementById( 'history-enabled' );
const historyStatus          = document.getElementById( 'history-status' );
const historyExplanation     = document.getElementById( 'history-explanation' );

let symbols       = [];
let documentUri   = '';
let outlineStatus = '';

let activePosition       = null;
let selectedKey          = '';
let selectedKeys         = new Set();
let selectionAnchor      = '';
let pendingNavigationKey = '';

let expandedState = new Map();

let filterHistory        = [];
let filterHistoryLimit   = 50;
let historyIndex         = -1;
let filterHistoryEnabled = true;

let searchMode     = 'substring';
let includeDetails = false;
let regexWorker    = null;
let regexRequestId = 0;

let showImplementationDetails = false;
let hidePropertiesAndFields   = false;

// Initialize and attach the context menu to the document
contextMenu.id     = 'context-menu';
contextMenu.hidden = true;

document.body.appendChild( contextMenu );


// Map vsCode symbol kinds to Codicon names and theme color categories
const symbolVisuals = {
	0  : [ 'symbol-file', 'file' ],
	1  : [ 'symbol-module', 'module' ],
	2  : [ 'symbol-namespace', 'namespace' ],
	3  : [ 'symbol-package', 'package' ],
	4  : [ 'symbol-class', 'class' ],
	5  : [ 'symbol-method', 'method' ],
	6  : [ 'symbol-property', 'property' ],
	7  : [ 'symbol-field', 'field' ],
	8  : [ 'symbol-constructor', 'constructor' ],
	9  : [ 'symbol-enum', 'enum' ],
	10 : [ 'symbol-interface', 'interface' ],
	11 : [ 'symbol-function', 'function' ],
	12 : [ 'symbol-variable', 'variable' ],
	13 : [ 'symbol-constant', 'constant' ],
	14 : [ 'symbol-string', 'string' ],
	15 : [ 'symbol-numeric', 'number' ],
	16 : [ 'symbol-boolean', 'boolean' ],
	17 : [ 'symbol-array', 'array' ],
	18 : [ 'symbol-object', 'object' ],
	19 : [ 'symbol-key', 'key' ],
	20 : [ 'symbol-null', 'null' ],
	21 : [ 'symbol-enum-member', 'enumMember' ],
	22 : [ 'symbol-struct', 'struct' ],
	23 : [ 'symbol-event', 'event' ],
	24 : [ 'symbol-operator', 'operator' ],
	25 : [ 'symbol-type-parameter', 'typeParameter' ]
};

// Flatten the symbol tree into entries for regular expression matching
function getRegexSearchEntries( items, parentPath = '' )
{
	const entries = [];

	for( const [ index, symbol ] of items.entries() )
	{
		const id = ( parentPath == '' ) ? index.toString() : `${parentPath}.${index}`;

		const name   = ( includeDetails == true ) ? symbol.name               : symbol.name.split( '(' )[ 0 ].trim();
		const detail = ( includeDetails == true ) ? ( symbol.detail ?? '' ) : '';

		entries.push( { id, name, detail } );
		entries.push( ...getRegexSearchEntries( symbol.children, id ) );
	}

	return entries;
}

// Run regular expression matching in a separate Web Worker
async function filterSymbolsWithWorker( query, requestId, items )
{
	if( regexWorker != null )
	{
		regexWorker.terminate();

		regexWorker = null;
	}

	let workerUrl = '';
	let worker    = null;

	try
	{
		const response = await fetch( document.body.dataset.regexWorker );

		if( response.ok == false )
		{
			return { error: 'Unable to load regular expression search' };
		}

		const source = await response.text();
		const blob   = new Blob( [ source ], { type: 'text/javascript' } );

		workerUrl = URL.createObjectURL( blob );
		worker    = new Worker( workerUrl );

		regexWorker = worker;

		return await new Promise( resolve =>
		{
			let finished = false;

			const timeout = setTimeout( () =>
			{
				finish( { error: 'Regular expression took too long' } );
			}, 200 );

			const finish = result =>
			{
				if( finished == true )
				{
					return;
				}

				finished = true;

				clearTimeout( timeout );
				worker.terminate();
				URL.revokeObjectURL( workerUrl );

				if( regexWorker === worker )
				{
					regexWorker = null;
				}

				resolve( result );
			};

			worker.addEventListener( 'message', event =>
			{
				if( event.data.id == requestId )
				{
					finish( event.data );
				}
			} );

			worker.addEventListener( 'error', () =>
			{
				finish( { error: 'Unable to run regular expression' } );
			} );

			worker.postMessage( { id: requestId, query, symbols: getRegexSearchEntries( items ) } );
		} );
	}
	catch( error )
	{
		if( worker != null )
		{
			worker.terminate();
		}

		if( workerUrl != '' )
		{
			URL.revokeObjectURL( workerUrl );
		}

		if( regexWorker === worker )
		{
			regexWorker = null;
		}

		return { error: 'Unable to start regular expression search' };
	}
}

// Hide local variables and constants, and optionally properties and fields, while promoting their descendants
function filterImplementationDetails( items )
{
	if( showImplementationDetails == true )
	{
		return items;
	}

	const results = [];

	const stack =
		[
			{
				items,
				index           : 0,
				output          : results,
				inCallableScope : false,
				parentOutput    : null,
				symbol          : null,
				hide            : false
			}
		];

	while( stack.length > 0 )
	{
		const current = stack[ stack.length - 1 ];

		if( current.index >= current.items.length )
		{
			stack.pop();

			if( current.parentOutput != null )
			{
				if( current.hide == true )
				{
					// Promote the children of a hidden symbol
					for( const child of current.output )
					{
						current.parentOutput.push( child );
					}
				}
				else
				{
					current.parentOutput.push( { ...current.symbol, children: current.output } );
				}
			}

			continue;
		}

		const symbol = current.items[ current.index++ ];

		const isCallable           = ( symbol.kind == 5 ) || ( symbol.kind == 8 ) || ( symbol.kind == 11 );
		const isVariableOrConstant = ( symbol.kind == 12 ) || ( symbol.kind == 13 );
		const isPropertyOrField    = ( symbol.kind == 6 ) || ( symbol.kind == 7 );

		const hide = ( current.inCallableScope == true )
			&& ( ( isVariableOrConstant == true )
				|| ( ( hidePropertiesAndFields == true ) && ( isPropertyOrField == true ) ) );

		stack.push( {
			items           : symbol.children,
			index           : 0,
			output          : [],
			inCallableScope : ( current.inCallableScope == true ) || ( isCallable == true ),
			parentOutput    : current.output,
			symbol,
			hide
		} );
	}

	return results;
}

// Filter symbols, preserve their qualified names, and promote matching descendants of non-matching parents
function filterSymbols(
	items,
	query,
	parentQualifiedName = '',
	matchMode           = 'substring',
	includeDetails      = false,
	regexMatches        = null,
	parentPath          = '',
	preserveOrder       = false )
{
	const normalizedQuery = query.toLowerCase();
	const results         = [];

	const stack =
		[
			{
				items,
				index: 0,
				results,
				preserveOrder,
				parent: null,
				parentQualifiedName,
				parentPath,
				symbol: null
			}
		];

	while( stack.length > 0 )
	{
		const current = stack[ stack.length - 1 ];

		if( current.index < current.items.length )
		{
			const index  = current.index++;
			const symbol = current.items[ index ];

			const parentSymbolPath = ( current.parent == null ) ? parentPath : current.symbolPath;

			const symbolPath = ( parentSymbolPath == '' ) ? index.toString() : `${parentSymbolPath}.${index}`;

			const parentName = ( current.parent == null ) ? parentQualifiedName : current.qualifiedName;

			const qualifiedName = ( parentName == '' ) ? symbol.name : `${parentName}.${symbol.name}`;

			const isCallable = ( symbol.kind == 5 ) || ( symbol.kind == 8 ) || ( symbol.kind == 11 );

			stack.push( {
				items               : symbol.children,
				index               : 0,
				results             : [],
				preserveOrder       : ( current.preserveOrder == true ) || ( isCallable == true ),
				parent              : current,
				parentQualifiedName : qualifiedName,
				parentPath          : symbolPath,
				symbol,
				symbolPath,
				qualifiedName
			} );

			continue;
		}

		stack.pop();

		if( current.preserveOrder == false )
		{
			current.results.sort( ( a, b ) =>
			{
				if( ( matchMode == 'fuzzy' ) && ( a.score != b.score ) )
				{
					return b.score - a.score;
				}

				if( matchMode == 'substring' )
				{
					const aStarts = a.name.toLowerCase().startsWith( normalizedQuery );
					const bStarts = b.name.toLowerCase().startsWith( normalizedQuery );

					if( aStarts != bStarts )
					{
						return ( aStarts == true ) ? -1 : 1;
					}
				}

				return a.name.localeCompare( b.name );
			} );
		}

		if( current.parent == null )
		{
			return current.results;
		}

		const symbol = current.symbol;
		const parent = current.parent;

		const detail = symbol.detail ?? '';

		const name = ( includeDetails == true ) ? symbol.name : symbol.name.split( '(' )[ 0 ].trim();

		const searchableDetail = ( includeDetails == true ) ? detail : '';

		let matches = false;
		let score   = -1;

		if( matchMode == 'regex' )
		{
			matches = regexMatches.has( current.symbolPath );
		}
		else if( matchMode == 'fuzzy' )
		{
			const nameScore   = getFuzzyScore( name, query );
			const detailScore = ( includeDetails == true ) ? getFuzzyScore( searchableDetail, query ) - 25 : -1;

			score   = Math.max( nameScore, detailScore );
			matches = ( score != -1 );
		}
		else
		{
			matches = ( name.toLowerCase().includes( normalizedQuery ) == true )
				|| ( searchableDetail.toLowerCase().includes( normalizedQuery ) == true );
		}

		if( matches == true )
		{
			parent.results.push( {
				...symbol,
				children      : current.results,
				qualifiedName : current.qualifiedName,
				score
			} );
		}
		else
		{
			for( const child of current.results )
			{
				parent.results.push( { ...child, parentName: child.parentName ?? symbol.name } );
			}

			if( ( current.preserveOrder == true )
				|| ( ( symbol.kind == 5 )
					|| ( symbol.kind == 8 )
					|| ( symbol.kind == 11 ) ) )
			{
				parent.preserveOrder = true;
			}
		}
	}

	return results;
}


// Calculate a relevance score for a fuzzy match
function getFuzzyScore( text, query )
{
	const lowerText  = text.toLowerCase();
	const lowerQuery = query.toLowerCase();

	let score         = 100;
	let textIndex     = 0;
	let previousIndex = -1;

	for( let i = 0; i < lowerQuery.length; i++ )
	{
		const index = lowerText.indexOf( lowerQuery[ i ], textIndex );

		if( index == -1 )
		{
			return -1;
		}

		// Reward matches at the beginning of words and camelCase segments
		if( index == 0 )
		{
			score += 30;
		}
		else if( ( /[^a-zA-Z0-9]/.test( text[ index - 1 ] ) == true )
			|| ( ( /[a-z]/.test( text[ index - 1 ] ) == true )
				&& ( /[A-Z]/.test( text[ index ] ) == true ) ) )
		{
			score += 20;
		}

		// Reward consecutive characters and penalize gaps
		if( previousIndex != -1 )
		{
			if( index == previousIndex + 1 )
			{
				score += 15;
			}
			else
			{
				score -= ( index - previousIndex - 1 ) * 2;
			}
		}
		else
		{
			score -= Math.min( index * 2, 50 );
		}

		previousIndex = index;
		textIndex     = index + 1;
	}

	// Slightly favor shorter symbol names
	score -= lowerText.length * 0.1;

	return score;
}

// Add the current filter to history without changing the existing order
function rememberFilter()
{
	const query = search.value.trim();

	if( ( filterHistoryEnabled == false )
		|| ( query == '' )
		|| ( filterHistory.includes( query ) == true ) )
	{
		return;
	}

	filterHistory.push( query );

	vscode.postMessage( { type: 'remember-filter', value: query } );
}

// Return a unique key based on a symbol's source range
function getSymbolKey( symbol )
{
	return `${symbol.rangeStartLine}:${symbol.rangeStartCharacter}:${symbol.rangeEndLine}:${symbol.rangeEndCharacter}`;
}

// Save the expanded or collapsed state of each symbol
function saveExpandedState()
{
	for( const row of outline.querySelectorAll( '.tree-row' ) )
	{
		const children = row.nextElementSibling;

		if( ( children != null ) && ( children.classList.contains( 'tree-children' ) == true ) )
		{
			expandedState.set( row.dataset.expansionKey, children.hidden == false );
		}
	}
}

// Find the deepest symbol containing the editor position
function findActiveSymbol( items, position )
{
	let result = null;

	for( const symbol of items )
	{
		// Check whether the editor position falls within the symbol's range
		const startsBefore = ( symbol.rangeStartLine < position.line )
			|| ( ( symbol.rangeStartLine === position.line ) && ( symbol.rangeStartCharacter <= position.character ) );

		const endsAfter = ( symbol.rangeEndLine > position.line )
			|| ( ( symbol.rangeEndLine === position.line ) && ( symbol.rangeEndCharacter >= position.character ) );

		if( ( startsBefore == true ) && ( endsAfter == true ) )
		{
			result = findActiveSymbol( symbol.children, position ) || symbol;
		}
	}

	return result;
}

// Apply the selection highlight to all selected rows
function applySelection()
{
	for( const row of outline.querySelectorAll( '.tree-row' ) )
	{
		row.classList.toggle( 'selected', selectedKeys.has( row.dataset.symbolKey ) );
	}
}

// Update the selected row without changing keyboard focus
function updateSelection( preserveSelection = false )
{
	if( activePosition == null )
	{
		return;
	}

	const symbol = findActiveSymbol( symbols, activePosition );
	const key    = ( symbol != null ) ? getSymbolKey( symbol ) : '';

	if( preserveSelection == false )
	{
		selectedKey = key;
		selectedKeys.clear();

		if( key != '' )
		{
			selectedKeys.add( key );
		}

		selectionAnchor = key;
	}

	applySelection();

	// Find the active row so its ancestors can be expanded
	const row = outline.querySelector( `.tree-row[data-symbol-key="${CSS.escape( key )}"]` );

	if( row != null )
	{
		expandAncestors( row );
		row.scrollIntoView( { block: 'nearest', inline: 'nearest' } );
	}
}

// Expand all collapsed ancestors of a tree row
function expandAncestors( row )
{
	let parent = row.parentElement;

	while( ( parent != null ) && ( parent !== outline ) )
	{
		// Reveal the child list and update its associated toggle control
		if( parent.classList.contains( 'tree-children' ) == true )
		{
			parent.hidden = false;

			const toggle = parent.previousElementSibling?.querySelector( '.tree-toggle' );

			if( toggle != null )
			{
				toggle.classList.remove( 'codicon-chevron-right' );
				toggle.classList.add( 'codicon-chevron-down' );
				toggle.setAttribute( 'aria-expanded', 'true' );
			}
		}

		parent = parent.parentElement;
	}
}

// Expand or collapse every branch in the displayed outline
function setAllExpanded( expanded )
{
	for( const row of outline.querySelectorAll( '.tree-row' ) )
	{
		const children = row.nextElementSibling;

		if( ( children == null )
			|| ( children.classList.contains( 'tree-children' ) == false ) )
		{
			continue;
		}

		const toggle = row.querySelector( '.tree-toggle' );

		children.hidden = !expanded;

		if( toggle != null )
		{
			toggle.setAttribute( 'aria-expanded', String( expanded ) );
			toggle.setAttribute( 'aria-label', ( ( expanded == true ) ? 'Collapse ' : 'Expand ' ) + row.dataset.symbolName );
			toggle.classList.toggle( 'codicon-chevron-down', expanded );
			toggle.classList.toggle( 'codicon-chevron-right', !expanded );
		}

		// Remember the new state for the next outline refresh
		expandedState.set( row.dataset.expansionKey, expanded );
	}
}

// Navigate to the next or previous symbol in the displayed outline
function navigateMatch( direction )
{
	const rows = [ ...outline.querySelectorAll( '.tree-row.clickable' ) ];

	if( rows.length == 0 )
	{
		return;
	}

	// Find the currently selected symbol
	const currentIndex = rows.findIndex( row => row.dataset.symbolKey === selectedKey );

	let nextIndex = 0;

	if( direction > 0 )
	{
		nextIndex = ( currentIndex == -1 ) ? 0 : ( currentIndex + 1 ) % rows.length;
	}
	else
	{
		nextIndex = ( currentIndex == -1 ) ? rows.length - 1 : ( currentIndex - 1 + rows.length ) % rows.length;
	}

	// Reuse the existing row-click navigation behavior
	rows[ nextIndex ].click();
}

// Close the context menu
function closeContextMenu()
{
	contextMenu.hidden = true;
	contextMenu.replaceChildren();
}

// Display the context menu for a symbol
function showContextMenu( event, row, symbol )
{
	event.preventDefault();
	event.stopPropagation();

	const key = row.dataset.symbolKey;

	// Preserve the current selection when right-clicking an already selected symbol
	if( selectedKeys.has( key ) == false )
	{
		selectedKeys.clear();
		selectedKeys.add( key );

		selectedKey     = key;
		selectionAnchor = key;

		applySelection();
	}

	contextMenu.replaceChildren();

	const multiple = selectedKeys.size > 1;

	const actions =
		[
			[ 'copy-names', ( multiple == true ) ? 'Copy Symbol Names'              : 'Copy Symbol Name' ],
			[ 'copy-qualified-names', ( multiple == true ) ? 'Copy Qualified Names' : 'Copy Qualified Name' ],
			[ 'separator', '' ],
			[ 'references', 'Show References' ],
			[ 'call-hierarchy', 'Show Call Hierarchy' ]
		];

	for( const [ action, label ] of actions )
	{
		if( action == 'separator' )
		{
			const separator = document.createElement( 'div' );

			separator.className = 'context-menu-separator';

			contextMenu.appendChild( separator );

			continue;
		}

		const button = document.createElement( 'button' );

		button.className      = 'context-menu-item';
		button.textContent    = label;
		button.dataset.action = action;

		// Call Hierarchy is available only for callable symbols
		if( ( action == 'call-hierarchy' )
			&& ( [ 5, 8, 11 ].includes( symbol.kind ) == false ) )
		{
			button.disabled = true;
		}

		button.addEventListener( 'click', event =>
		{
			event.stopPropagation();

			if( ( action == 'copy-names' ) || ( action == 'copy-qualified-names' ) )
			{
				const selectedRows = Array.from( outline.querySelectorAll( '.tree-row.clickable' ) )
					.filter( row => selectedKeys.has( row.dataset.symbolKey ) );

				const names = selectedRows.map( row =>
				{
					const name = ( action == 'copy-names' ) ? row.dataset.symbolName : row.dataset.qualifiedName;

					return name.replace( /\(([^()]*)\)/g, ( match, parameters ) => ( parameters.trim() == '' ) ? match : `( ${parameters.trim()} )` );
				} );

				vscode.postMessage( { type: 'copy', names } );
			}
			else if( ( action == 'references' ) || ( action == 'call-hierarchy' ) )
			{
				vscode.postMessage( { type: action, uri: documentUri, line: symbol.line, character: symbol.character } );
			}
			closeContextMenu();
		} );

		contextMenu.appendChild( button );
	}

	contextMenu.hidden = false;

	const menuWidth  = contextMenu.offsetWidth;
	const menuHeight = contextMenu.offsetHeight;

	contextMenu.style.left = Math.min( event.clientX, window.innerWidth - menuWidth - 4 ) + 'px';
	contextMenu.style.top  = Math.min( event.clientY, window.innerHeight - menuHeight - 4 ) + 'px';
}

// Create one tree item with its qualified name and recursively add its children
function createTreeItem( symbol, parentKey = '', siblingIndex = 0, parentQualifiedName = '' )
{
	const item          = document.createElement( 'li' );
	const row           = document.createElement( 'div' );
	const expansionKey  = `${parentKey}/${symbol.kind}                                           : ${symbol.name}:${siblingIndex}`;
	const qualifiedName = symbol.qualifiedName ?? ( ( parentQualifiedName == '' ) ? symbol.name : `${parentQualifiedName}.${symbol.name}` );

	// Store the symbol's source position for keyboard navigation
	row.dataset.line      = symbol.line;
	row.dataset.character = symbol.character;

	row.className             = 'tree-row clickable';
	row.tabIndex              = -1;
	row.dataset.symbolKey     = getSymbolKey( symbol );
	row.dataset.expansionKey  = expansionKey;
	row.dataset.symbolName    = symbol.name;
	row.dataset.qualifiedName = qualifiedName;

	// Add the expand/collapse control when the symbol has children
	if( symbol.children.length > 0 )
	{
		const toggle   = document.createElement( 'button' );
		const expanded = expandedState.get( expansionKey ) ?? false;

		toggle.className = 'tree-toggle codicon';
		toggle.classList.add( ( expanded == true ) ? 'codicon-chevron-down'     : 'codicon-chevron-right' );
		toggle.setAttribute( 'aria-label', ( ( expanded == true ) ? 'Collapse ' : 'Expand ' ) + symbol.name );
		toggle.setAttribute( 'aria-expanded', String( expanded ) );

		const children = document.createElement( 'ul' );

		children.className = 'tree-children';
		children.hidden    = !expanded;

		toggle.addEventListener( 'click', event =>
		{
			event.stopPropagation();

			const expanded = toggle.getAttribute( 'aria-expanded' ) === 'true';

			toggle.setAttribute( 'aria-expanded', String( ( expanded == false ) ) );
			toggle.setAttribute( 'aria-label', ( ( expanded == true ) ? 'Expand ' : 'Collapse ' ) + symbol.name );
			toggle.classList.toggle( 'codicon-chevron-down', ( expanded == false ) );
			toggle.classList.toggle( 'codicon-chevron-right', expanded );

			children.hidden = expanded;

			expandedState.set( expansionKey, !expanded );
		} );

		row.appendChild( toggle );

		// Create each child recursively, preserving its position in the hierarchy
		for( const [ index, child ] of symbol.children.entries() )
		{
			children.appendChild( createTreeItem( child, expansionKey, index, qualifiedName ) );
		}

		item.appendChild( row );
		item.appendChild( children );
	}
	else
	{
		// Keep symbol names aligned when there is no expand/collapse control
		const spacer     = document.createElement( 'span' );
		spacer.className = 'tree-spacer';

		row.appendChild( spacer );
		item.appendChild( row );
	}

	// Add the symbol icon and its vsCode theme color
	const visual = symbolVisuals[ symbol.kind ] || [ 'symbol-misc', '' ];
	const icon   = document.createElement( 'span' );

	icon.className = 'symbol-icon codicon codicon-' + visual[ 0 ];

	if( visual[ 1 ] != '' )
	{
		icon.style.color = 'var(--vscode-symbolIcon-' + visual[ 1 ] + 'Foreground)';
	}

	row.appendChild( icon );

	// Add the symbol name, muting any parameter list
	const name    = document.createElement( 'span' );
	const opening = symbol.name.indexOf( '(' );
	const closing = symbol.name.lastIndexOf( ')' );

	name.className = 'symbol-name';

	const parameters = ( ( opening != -1 ) && ( closing > opening ) ) ? symbol.name.slice( opening + 1, closing ).trim() : '';

	if( parameters != '' )
	{
		name.appendChild( document.createTextNode( symbol.name.slice( 0, opening + 1 ) + ' ' ) );

		const muted = document.createElement( 'span' );

		muted.className   = 'symbol-parameters';
		muted.textContent = parameters;

		name.appendChild( muted );
		name.appendChild( document.createTextNode( ' ' + symbol.name.slice( closing ) ) );
	}
	else
	{
		name.textContent = symbol.name;
	}

	if( visual[ 1 ] != '' )
	{
		name.style.color = icon.style.color;
	}

	row.appendChild( name );

	// Add the original parent name when a matching descendant was promoted
	if( symbol.parentName != null )
	{
		const parent = document.createElement( 'span' );

		parent.className   = 'symbol-parent';
		parent.textContent = `(${symbol.parentName})`;

		row.appendChild( parent );
	}

	// Add optional symbol details
	if( symbol.detail != '' )
	{
		const detail       = document.createElement( 'span' );
		detail.className   = 'symbol-detail';
		detail.textContent = symbol.detail;

		row.appendChild( detail );
	}

	// Navigate to the symbol declaration when its row is activated
	row.title = 'Go to ' + symbol.name;

	// Select the symbol and navigate to its declaration
	row.addEventListener( 'click', event =>
	{
		const key  = row.dataset.symbolKey;
		const rows = Array.from( outline.querySelectorAll( '.tree-row.clickable' ) )
			.filter( row => row.getClientRects().length > 0 );

		if( ( event.shiftKey == true ) && ( selectionAnchor != '' ) )
		{
			const anchorIndex  = rows.findIndex( item => item.dataset.symbolKey === selectionAnchor );
			const currentIndex = rows.indexOf( row );

			if( anchorIndex != -1 )
			{
				if( event.ctrlKey == false )
				{
					selectedKeys.clear();
				}

				const start = Math.min( anchorIndex, currentIndex );
				const end   = Math.max( anchorIndex, currentIndex );

				for( let index = start; index <= end; index++ )
				{
					selectedKeys.add( rows[ index ].dataset.symbolKey );
				}
			}
			else
			{
				selectedKeys.clear();
				selectedKeys.add( key );

				selectionAnchor = key;
			}
		}
		else if( event.ctrlKey == true )
		{
			if( selectedKeys.has( key ) == true )
			{
				selectedKeys.delete( key );
			}
			else
			{
				selectedKeys.add( key );
			}

			if( selectionAnchor == '' )
			{
				selectionAnchor = key;
			}
		}
		else
		{
			selectedKeys.clear();
			selectedKeys.add( key );

			selectionAnchor = key;
		}

		selectedKey = key;

		applySelection();

		expandAncestors( row );

		row.scrollIntoView( { block: 'nearest', inline: 'nearest' } );
		row.focus();

		pendingNavigationKey = key;

		vscode.postMessage( { type: 'navigate', uri: documentUri, line: symbol.line, character: symbol.character } );
	} );

	// Display the custom context menu on right-click
	row.addEventListener( 'contextmenu', event => { showContextMenu( event, row, symbol ); } );

	return item;
}

// Count all symbols, including nested children
function countSymbols( items )
{
	return items.reduce( ( count, symbol ) => count + 1 + countSymbols( symbol.children ), 0 );
}

// Replace the displayed outline using the current filter
function renderOutline()
{
	if( search.value.trim() == '' )
	{
		saveExpandedState();
	}

	const query          = search.value.trim();
	const requestId      = ++regexRequestId;
	const displaySymbols = filterImplementationDetails( symbols );

	if( ( query != '' ) && ( searchMode == 'regex' ) )
	{
		filterSymbolsWithWorker( query, requestId, displaySymbols ).then( result =>
		{
			// Ignore results from an outdated search
			if( requestId != regexRequestId )
			{
				return;
			}

			if( result.error != null )
			{
				renderOutlineResults( [], query, result.error );

				return;
			}

			const filtered = filterSymbols( displaySymbols, query, '', searchMode, includeDetails, new Set( result.matches ) );

			renderOutlineResults( filtered, query );
		} );

		return;
	}

	if( regexWorker != null )
	{
		regexWorker.terminate();
		regexWorker = null;
	}

	const filtered = ( query != '' ) ? filterSymbols( displaySymbols, query, '', searchMode, includeDetails ) : displaySymbols;

	renderOutlineResults( filtered, query );
}

// Render the filtered or original symbol tree
function renderOutlineResults( filtered, query, filterError = '' )
{
	outline.replaceChildren();

	const totalCount = countSymbols( filterImplementationDetails( symbols ) );
	const shownCount = countSymbols( filtered );

	// Send the symbol counts to the extension to update the view title
	vscode.postMessage( { type: 'update-counts', total: totalCount, shown: shownCount, filtered: query != '' } );

	// Display a message when there are no symbols to show
	if( filtered.length === 0 )
	{
		const empty = document.createElement( 'li' );

		empty.className = 'empty-message';

		if( filterError != '' )
		{
			empty.textContent = filterError;
		}
		else
		{
			empty.textContent = ( outlineStatus != '' ) ? outlineStatus : ( query != '' ) ? 'No matching symbols' : 'No symbols found';
		}

		outline.appendChild( empty );
	}
	else
	{
		// Create the visible tree from the filtered or original symbols
		for( const [ index, symbol ] of filtered.entries() )
		{
			outline.appendChild( createTreeItem( symbol, '', index ) );
		}
	}

	// Display a notice when the outline has been truncated
	if( ( filtered.length > 0 ) && ( outlineStatus != '' ) )
	{
		const notice = document.createElement( 'li' );

		notice.className   = 'empty-message';
		notice.textContent = outlineStatus;

		outline.appendChild( notice );
	}

	// Restore the editor's current selection after rebuilding the tree
	updateSelection();
}

// Display the saved filter history
function renderFilterHistory()
{
	historyList.replaceChildren();

	if( filterHistory.length == 0 )
	{
		const empty = document.createElement( 'div' );

		empty.textContent    = 'No saved searches';
		empty.style.padding  = '8px 10px';
		empty.style.color    = 'var(--vscode-descriptionForeground)';
		empty.style.fontSize = '12px';

		historyList.appendChild( empty );
	}
	else
	{
		for( const query of filterHistory )
		{
			const item         = document.createElement( 'div' );
			const selectButton = document.createElement( 'button' );
			const deleteButton = document.createElement( 'button' );

			item.className = 'history-item';

			selectButton.className   = 'history-query';
			selectButton.type        = 'button';
			selectButton.textContent = query;
			selectButton.title       = query;

			selectButton.addEventListener( 'click', () =>
			{
				search.value = query;
				historyIndex = -1;

				renderOutline();
				closeFilterHistory();

				search.focus();
			} );

			deleteButton.className = 'history-delete codicon codicon-trash';
			deleteButton.type      = 'button';
			deleteButton.title     = 'Delete entry';

			deleteButton.setAttribute( 'aria-label', 'Delete entry' );

			deleteButton.addEventListener( 'click', () =>
			{
				vscode.postMessage( { type: 'delete-filter-history', value: query } );
			} );

			item.appendChild( selectButton );
			item.appendChild( deleteButton );

			historyList.appendChild( item );
		}
	}

	clearHistoryButton.disabled = filterHistory.length == 0;

	if( historyPopup.hidden == false )
	{
		positionFilterHistory();
	}
}

// Position the filter history popup relative to its button
function positionFilterHistory()
{
	const buttonRect = filterHistoryButton.getBoundingClientRect();
	const popupRect  = historyPopup.getBoundingClientRect();

	let top = buttonRect.bottom + 4;

	if( ( top + popupRect.height ) > window.innerHeight )
	{
		top = buttonRect.top - popupRect.height - 4;
	}

	historyPopup.style.top  = `${Math.max( 8, top )}px`;
	historyPopup.style.left = `${buttonRect.left}px`;
}

// Open the filter history popup
function openFilterHistory()
{
	renderFilterHistory();

	historyPopup.hidden = false;

	positionFilterHistory();

	// Keep the button pressed
	filterHistoryButton.setAttribute( 'aria-pressed', 'true' );
}

// Close the filter history popup
function closeFilterHistory()
{
	historyPopup.hidden = true;

	filterHistoryButton.setAttribute( 'aria-pressed', 'false' );
}

// Navigate keyboard focus through visible rows
outline.addEventListener( 'keydown', event =>
{
	// Return focus to the filter when typing or editing text
	if( ( event.key.length == 1 )
		&& ( event.ctrlKey == false )
		&& ( event.altKey == false )
		&& ( event.metaKey == false ) )
	{
		event.preventDefault();

		const start = search.selectionStart;
		const end   = search.selectionEnd;

		search.focus();
		search.setRangeText( event.key, start, end, 'end' );
		search.dispatchEvent( new Event( 'input', { bubbles: true } ) );

		return;
	}
	else if( ( event.key == 'Backspace' ) || ( event.key == 'Delete' ) )
	{
		event.preventDefault();

		const start = search.selectionStart;
		const end   = search.selectionEnd;

		search.focus();

		if( start != end )
		{
			search.setRangeText( '', start, end, 'end' );
		}
		else if( ( event.key == 'Backspace' ) && ( start > 0 ) )
		{
			search.setRangeText( '', start - 1, start, 'end' );
		}
		else if( ( event.key == 'Delete' ) && ( end < search.value.length ) )
		{
			search.setRangeText( '', end, end + 1, 'end' );
		}

		search.dispatchEvent( new Event( 'input', { bubbles: true } ) );

		return;
	}
	else if( ( event.key == 'Escape' )
		|| ( ( event.key == 'Tab' ) && ( event.shiftKey == true ) ) )
	{
		event.preventDefault();
		search.focus();

		return;
	}

	// Handle symbol navigation keys
	if( ( event.key !== 'ArrowDown' )
		&& ( event.key !== 'ArrowUp' )
		&& ( event.key !== 'ArrowRight' )
		&& ( event.key !== 'Enter' ) )
	{
		return;
	}

	// Exclude rows hidden inside collapsed branches
	const rows = Array.from( outline.querySelectorAll( '.tree-row.clickable' ) )
		.filter( row => row.getClientRects().length > 0 );

	const current = rows.indexOf( document.activeElement );

	// Enter activates the focused row
	if( event.key === 'Enter' )
	{
		if( current >= 0 )
		{
			event.preventDefault();
			rows[ current ].click();
		}

		return;
	}

	// Right arrow navigates to the focused symbol and transfers focus to the editor
	if( event.key === 'ArrowRight' )
	{
		if( current >= 0 )
		{
			event.preventDefault();

			const row = rows[ current ];

			vscode.postMessage( {
				type: 'navigate-focus',
				uri: documentUri,
				line: Number( row.dataset.line ),
				character: Number( row.dataset.character )
			} );
		}

		return;
	}

	// Up/down arrow keys move focus without navigating the editor
	event.preventDefault();

	if( rows.length === 0 )
	{
		return;
	}

	let next = 0;

	if( current != -1 )
	{
		const direction = ( event.key === 'ArrowDown' ) ? 1 : -1;

		next = ( current + direction + rows.length ) % rows.length;
	}

	rows[ next ].focus();
} );

// Clear the filter and return focus to the search field
clear.addEventListener( 'click', () =>
{
	search.value = '';

	renderOutline();
	search.focus();
} );

// Handle filter history and clear the current filter
search.addEventListener( 'keydown', event =>
{
	if( event.key == 'Escape' )
	{
		search.value = '';
		historyIndex = -1;

		renderOutline();
	}
	else if( event.key == 'Enter' )
	{
		rememberFilter();

		historyIndex = -1;

		// Move keyboard focus to the first visible symbol
		const rows = Array.from( outline.querySelectorAll( '.tree-row.clickable' ) )
			.filter( row => row.getClientRects().length > 0 );

		if( rows.length > 0 )
		{
			event.preventDefault();
			rows[ 0 ].focus();
		}
	}
	else if( event.shiftKey == true )
	{
		// Shift key pressed
		if( event.key == 'ArrowUp' )
		{
			if( filterHistory.length == 0 )
			{
				return;
			}

			if( historyIndex == -1 )
			{
				historyIndex = filterHistory.length - 1;
			}
			else
			{
				historyIndex = ( historyIndex - 1 + filterHistory.length ) % filterHistory.length;
			}

			search.value = filterHistory[ historyIndex ];

			renderOutline();
			event.preventDefault();
		}
		else if( event.key == 'ArrowDown' )
		{
			if( historyIndex == -1 )
			{
				return;
			}

			if( historyIndex < filterHistory.length - 1 )
			{
				historyIndex++;
				search.value = filterHistory[ historyIndex ];
			}
			else
			{
				historyIndex = ( historyIndex + 1 ) % filterHistory.length;
			}

			renderOutline();
			event.preventDefault();
		}
	}
	else
	{
		// Move keyboard focus to the selected symbol or the first visible symbol
		if( ( event.key == 'ArrowUp' ) || ( event.key == 'ArrowDown' ) )
		{
			const rows = Array.from( outline.querySelectorAll( '.tree-row.clickable' ) )
				.filter( row => row.getClientRects().length > 0 );

			if( rows.length > 0 )
			{
				const selected = rows.find( row => row.dataset.symbolKey === selectedKey );

				event.preventDefault();

				( selected ?? rows[ 0 ] ).focus();
			}
		}
	}
} );

// Rebuild the outline whenever the filter text changes and reset history navigation
search.addEventListener( 'input', () =>
{
	historyIndex = -1;

	renderOutline();
} );

// Remember the current filter when leaving the search field
search.addEventListener( 'blur', () =>
{
	rememberFilter();

	historyIndex = -1;
} );

// Toggle the visibility of implementation details
implementationDetailsButton.addEventListener( 'click', () =>
{
	showImplementationDetails = ( showImplementationDetails == false );

	implementationDetailsButton.setAttribute( 'aria-pressed', showImplementationDetails.toString() );

	vscode.postMessage( { type: 'implementation-details', value: showImplementationDetails } );

	historyIndex = -1;

	renderOutline();
} );

// Expand every branch
expandAll.addEventListener( 'click', () => { setAllExpanded( true ); } );

// Collapse every branch
collapseAll.addEventListener( 'click', () => { setAllExpanded( false ); } );

// Navigate to the next matching symbol
nextMatch.addEventListener( 'click', () => { navigateMatch( 1 ); } );

// Navigate to the previous matching symbol
previousMatch.addEventListener( 'click', () => { navigateMatch( -1 ); } );

// Set the search mode and update its buttons and saved settings
function setSearchMode( mode )
{
	searchMode = mode;

	fuzzySearch.setAttribute( 'aria-pressed', ( searchMode == 'fuzzy' ).toString() );
	regexSearch.setAttribute( 'aria-pressed', ( searchMode == 'regex' ).toString() );

	vscode.postMessage( { type : 'fuzzy-search', value: searchMode == 'fuzzy' } );
	vscode.postMessage( { type : 'regex-search', value: searchMode == 'regex' } );

	historyIndex = -1;

	renderOutline();
}

// Toggle fuzzy search
fuzzySearch.addEventListener( 'click', () =>
{
	setSearchMode( searchMode == 'fuzzy' ? 'substring' : 'fuzzy' );
} );

// Toggle regex search
regexSearch.addEventListener( 'click', () =>
{
	setSearchMode( searchMode == 'regex' ? 'substring' : 'regex' );
} );

// Toggle whether parameter lists and symbol details are included in searches
includeDetailsButton.addEventListener( 'click', () =>
{
	includeDetails = ( includeDetails == false );

	includeDetailsButton.setAttribute( 'aria-pressed', includeDetails.toString() );

	vscode.postMessage( { type: 'include-details', value: includeDetails } );

	historyIndex = -1;

	renderOutline();
} );

// Close the context menu when clicking elsewhere
document.addEventListener( 'click', closeContextMenu );

// Close the context menu when pressing Escape
document.addEventListener( 'keydown', event =>
{
	if( event.key == 'Escape' )
	{
		closeContextMenu();
	}
} );

// Close the context menu when scrolling
document.getElementById( 'outline-container' ).addEventListener( 'scroll', closeContextMenu );

// Toggle the filter history popup
filterHistoryButton.addEventListener( 'click', () =>
{
	DebugLog( 'Filter history button clicked' );

	if( historyPopup.hidden == true )
	{
		openFilterHistory();
	}
	else
	{
		closeFilterHistory();
	}

	DebugLog( 'Popup hidden:', historyPopup.hidden );
} );

// Clear all saved filters
clearHistoryButton.addEventListener( 'click', () => { vscode.postMessage( { type: 'clear-filter-history' } ); } );

// Save the maximum filter history size
historyLimitInput.addEventListener( 'change', () =>
{
	const limit = Number( historyLimitInput.value );

	if( ( Number.isSafeInteger( limit ) == true )
		&& ( limit >= 10 )
		&& ( limit <= 999 ) )
	{
		filterHistoryLimit = limit;

		vscode.postMessage( { type: 'update-filter-history-limit', value: limit } );
	}
	else
	{
		historyLimitInput.value = filterHistoryLimit.toString();
	}
} );

// Enable or disable filter history recording
historyEnabledCheckbox.addEventListener( 'change', () =>
{
	filterHistoryEnabled = ( historyEnabledCheckbox.checked == true );

	historyLimitInput.disabled = ( filterHistoryEnabled == false );

	historyStatus.hidden      = ( filterHistoryEnabled == true );
	historyExplanation.hidden = ( filterHistoryEnabled == true );

	vscode.postMessage( { type: 'filter-history-enabled', value: filterHistoryEnabled } );
} );

// Close the popup when clicking outside it
document.addEventListener( 'click', event =>
{
	if( ( historyPopup.hidden == false )
		&& ( historyPopup.contains( event.target ) == false )
		&& ( filterHistoryButton.contains( event.target ) == false ) )
	{
		closeFilterHistory();
	}
} );

// Close the popup when pressing Escape
document.addEventListener( 'keydown', event =>
{
	if( ( event.key == 'Escape' ) && ( historyPopup.hidden == false ) )
	{
		closeFilterHistory();

		event.preventDefault();
		event.stopPropagation();
	}
}, true );

// Receive outline and editor-selection updates from the extension
window.addEventListener( 'message', event =>
{
	const message = event.data;

	switch( message.type )
	{
		case 'update':
			symbols       = message.symbols;
			documentUri   = message.uri;
			outlineStatus = message.status;

			renderOutline();

			break;

		case 'implementation-details-setting':
			showImplementationDetails = message.value == true;

			implementationDetailsButton.setAttribute( 'aria-pressed', showImplementationDetails.toString() );

			renderOutline();

			break;

		case 'hide-properties-fields-setting':
			hidePropertiesAndFields = message.value == true;

			renderOutline();

			break;

		case 'include-details-setting':
			includeDetails = message.value == true;

			includeDetailsButton.setAttribute( 'aria-pressed', includeDetails.toString() );

			renderOutline();

			break;

		case 'fuzzy-search-setting':
			if( message.value == true )
			{
				searchMode = 'fuzzy';

				regexSearch.setAttribute( 'aria-pressed', 'false' );
			}

			fuzzySearch.setAttribute( 'aria-pressed', ( message.value == true ).toString() );

			renderOutline();

			break;

		case 'regex-search-setting':
			if( message.value == true )
			{
				searchMode = 'regex';

				fuzzySearch.setAttribute( 'aria-pressed', 'false' );
			}

			regexSearch.setAttribute( 'aria-pressed', ( message.value == true ).toString() );

			renderOutline();

			break;

		case 'filter-history-setting':
			filterHistory = Array.isArray( message.history ) ? message.history.filter( query => typeof query == 'string' ) : [];

			filterHistoryLimit   = message.limit;
			filterHistoryEnabled = ( message.enabled == true );

			historyLimitInput.value        = filterHistoryLimit.toString();
			historyEnabledCheckbox.checked = filterHistoryEnabled;
			historyLimitInput.disabled     = filterHistoryEnabled == false;

			historyStatus.hidden      = filterHistoryEnabled == true;
			historyExplanation.hidden = filterHistoryEnabled == true;

			renderFilterHistory();

			break;

		case 'focusSearch':
			document.getElementById( 'search' )?.focus();

			break;

		case 'selection':
			// Store the editor cursor position and update the highlighted symbol
			activePosition = { line: message.line, character: message.character };

			const symbol            = findActiveSymbol( symbols, activePosition );
			const key               = ( symbol != null ) ? getSymbolKey( symbol ) : '';
			const preserveSelection = ( key != '' ) && ( key === pendingNavigationKey );

			pendingNavigationKey = '';

			updateSelection( preserveSelection );

			break;
	}
} );

// Notify the extension that the Webview is ready to receive data
vscode.postMessage( { type: 'ready' } );

// Writes a debug message to the Seagull output channel
function DebugLog( ...message )
{
	if( DEBUG == true )
	{
		vscode.postMessage( {
			type : "debug",
			text : message.map( value => ( typeof value === 'string' ) ? value : JSON.stringify( value ) ).join( ' ' )
		} );
	}
}