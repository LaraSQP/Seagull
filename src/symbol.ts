import * as vscode from 'vscode';

// Maximum size of the outline
export const MAX_SYMBOLS      = 10000;
export const MAX_SYMBOL_DEPTH = 100;

// Represents one symbol in the document outline
export interface OutlineSymbol
{
	name           : string;
	kind           : vscode.SymbolKind;
	detail         : string;
	range          : vscode.Range;
	selectionRange : vscode.Range;
	children       : OutlineSymbol[];
}

// Convert vsCode document symbols into Seagull's outline model
export function createOutlineSymbols( symbols: ( vscode.DocumentSymbol | vscode.SymbolInformation )[] ): { symbols: OutlineSymbol[]; truncated: boolean; }
{
	const outline: OutlineSymbol[] = [];

	const stack =
		[
			{
				symbols,
				index  : 0,
				parent : outline,
				depth  : 1
			}
		];

	let count     = 0;
	let truncated = false;

	while( stack.length > 0 )
	{
		const current = stack[ stack.length - 1 ];

		if( current.index >= current.symbols.length )
		{
			stack.pop();

			continue;
		}

		if( count >= MAX_SYMBOLS )
		{
			truncated = true;

			break;
		}

		const symbol = current.symbols[ current.index++ ];

		const item: OutlineSymbol = ( 'children' in symbol )
			? {
				name           : symbol.name,
				kind           : symbol.kind,
				detail         : symbol.detail,
				range          : symbol.range,
				selectionRange : symbol.selectionRange,
				children       : []
			}
			: {
				name           : symbol.name,
				kind           : symbol.kind,
				detail         : '',
				range          : symbol.location.range,
				selectionRange : symbol.location.range,
				children       : []
			};

		current.parent.push( item );

		count++;

		if( ( 'children' in symbol ) && ( symbol.children.length > 0 ) )
		{
			if( current.depth >= MAX_SYMBOL_DEPTH )
			{
				truncated = true;

				continue;
			}

			stack.push( {
				symbols : symbol.children,
				index   : 0,
				parent  : item.children,
				depth   : current.depth + 1
			} );
		}
	}

	return { symbols: outline, truncated };
}

// Remove a redundant root when only one top-level symbol exists
export function removeRedundantRoot( symbols: OutlineSymbol[] ): OutlineSymbol[]
{
	// Keep all symbols when there is more than one root
	if( symbols.length !== 1 )
	{
		return symbols;
	}

	// Promote the single root's children
	return symbols[ 0 ].children;
}

// Return the sorting category for a symbol
function getSymbolCategory( kind: vscode.SymbolKind ): string
{
	switch( kind )
	{
		case vscode.SymbolKind.Function    :
		case vscode.SymbolKind.Method      :
		case vscode.SymbolKind.Constructor :
			return 'functions';

		case vscode.SymbolKind.Event:
			return 'events';

		case vscode.SymbolKind.Class  :
		case vscode.SymbolKind.Struct :
			return 'classes';

		case vscode.SymbolKind.Interface:
			return 'interfaces';

		case vscode.SymbolKind.Enum          :
		case vscode.SymbolKind.TypeParameter :
			return 'types';

		case vscode.SymbolKind.Module    :
		case vscode.SymbolKind.Namespace :
		case vscode.SymbolKind.Package   :
			return 'namespaces';

		case vscode.SymbolKind.Variable :
		case vscode.SymbolKind.Field    :
		case vscode.SymbolKind.Property :
			return 'variables';

		case vscode.SymbolKind.Constant   :
		case vscode.SymbolKind.EnumMember :
			return 'constants';

		case vscode.SymbolKind.String  :
		case vscode.SymbolKind.Number  :
		case vscode.SymbolKind.Boolean :
		case vscode.SymbolKind.Array   :
		case vscode.SymbolKind.Object  :
		case vscode.SymbolKind.Key     :
		case vscode.SymbolKind.Null    :
			return 'data';

		default:
			return 'other';
	}
}

// Sort symbols by category and name, preserving source order inside callable scopes
export function sortOutlineSymbols( symbols: OutlineSymbol[], categoryOrder: string[], preserveOrder = false ): OutlineSymbol[]
{
	const sorted = symbols.map( symbol => ( {
		...symbol,
		children: sortOutlineSymbols(
			symbol.children,
			categoryOrder,
			( preserveOrder == true ) || ( isCallableSymbol( symbol.kind ) == true )
		)
	} ) );

	// Preserve the provider's source order inside callable scopes
	if( preserveOrder == true )
	{
		return sorted;
	}

	return sorted.sort( ( a, b ) =>
	{
		const categoryA = categoryOrder.indexOf( getSymbolCategory( a.kind ) );
		const categoryB = categoryOrder.indexOf( getSymbolCategory( b.kind ) );

		// Sort by category first
		if( categoryA !== categoryB )
		{
			return categoryA - categoryB;
		}

		// Sort alphabetically within each category
		return a.name.localeCompare( b.name );
	} );
}

// Check whether a symbol represents a callable scope
function isCallableSymbol( kind: vscode.SymbolKind ): boolean
{
	return ( kind == vscode.SymbolKind.Function )
		|| ( kind == vscode.SymbolKind.Method )
		|| ( kind == vscode.SymbolKind.Constructor );
}