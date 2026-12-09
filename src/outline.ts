import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { OutlineSymbol } from './symbol';
import { HandleWebviewDebug } from "./Debug";

// Represents the data sent to the Webview
interface WebviewSymbol
{
	name                : string;
	kind                : number;
	detail              : string;
	line                : number;
	character           : number;
	children            : WebviewSymbol[];
	rangeStartLine      : number;
	rangeStartCharacter : number;
	rangeEndLine        : number;
	rangeEndCharacter   : number;
}

// Provides the Seagull Webview
export class OutlineProvider implements vscode.WebviewViewProvider
{
	private readonly DEFAULT_FILTER_HISTORY_LIMIT = 50;

	private webviewView? : vscode.WebviewView;
	private symbols      : OutlineSymbol[] = [];
	private status                         = '';
	private documentUri                    = '';
	private filterHistory: string[]        = [];
	private filterHistoryLimit             = this.DEFAULT_FILTER_HISTORY_LIMIT;
	private filterHistoryEnabled           = true;

	constructor( private readonly context: vscode.ExtensionContext, private readonly extensionUri: vscode.Uri ) { }

	// Initialize the Webview when vsCode displays it
	resolveWebviewView( webviewView: vscode.WebviewView ): void
	{
		this.webviewView = webviewView;

		webviewView.webview.options = { enableScripts: true, localResourceRoots: [ vscode.Uri.joinPath( this.extensionUri, 'out', 'webview' ) ] };

		// Handle messages from the Webview
		webviewView.webview.onDidReceiveMessage( async message =>
		{
			if( message.type === 'ready' )
			{
				this.sendSymbols();

				webviewView.webview.postMessage( {
					type  : 'implementation-details-setting',
					value : this.context.workspaceState.get<boolean>( 'seagull.showImplementationDetails', false )
				} );

				webviewView.webview.postMessage( {
					type  : 'hide-properties-fields-setting',
					value : vscode.workspace.getConfiguration().get<boolean>( 'seagull.hidePropertiesAndFields', false
					)
				} );

				webviewView.webview.postMessage( {
					type  : 'include-details-setting',
					value : this.context.workspaceState.get<boolean>( 'seagull.includeDetails', false )
				} );

				webviewView.webview.postMessage( {
					type  : 'fuzzy-search-setting',
					value : this.context.workspaceState.get<boolean>( 'seagull.fuzzySearch', false )
				} );

				webviewView.webview.postMessage( {
					type  : 'regex-search-setting',
					value : this.context.workspaceState.get<boolean>( 'seagull.regexSearch', false )
				} );

				this.filterHistoryEnabled = this.context.workspaceState.get<boolean>( 'seagull.filterHistoryEnabled', true );

				const savedHistory = this.context.workspaceState.get<string[]>( 'seagull.filterHistory', [] );
				const savedLimit = this.context.workspaceState.get<number>(
					'seagull.filterHistoryLimit',
					this.DEFAULT_FILTER_HISTORY_LIMIT

				);

				this.filterHistory = Array.isArray( savedHistory )
					? savedHistory.filter( ( query ) : query is string => typeof query === 'string' )
                                      : [];

				this.filterHistoryLimit = Number.isSafeInteger( savedLimit )
					? Math.min( 999, Math.max( 10, savedLimit ) )
					: this.DEFAULT_FILTER_HISTORY_LIMIT;

				if( this.filterHistory.length > this.filterHistoryLimit )
				{
					this.filterHistory = this.filterHistory.slice( -this.filterHistoryLimit );
				}

				// Put focus on the filter
				webviewView.webview.postMessage( { type: 'focusSearch' } );

				// Send the saved filter history and its limit to the Webview
				this.sendFilterHistory();
			}
			else if( message.command === "debug" && typeof message.text === "string" )
			{
				HandleWebviewDebug( message.text );
			}
			else if( message.type === 'implementation-details' && typeof message.value === 'boolean' )
			{
				await this.context.workspaceState.update( 'seagull.showImplementationDetails', message.value );
			}
			else if( message.type === 'include-details' && typeof message.value === 'boolean' )
			{
				await this.context.workspaceState.update( 'seagull.includeDetails', message.value );
			}
			else if( message.type === 'fuzzy-search' && typeof message.value === 'boolean' )
			{
				await this.context.workspaceState.update( 'seagull.fuzzySearch', message.value );
			}
			else if( message.type === 'regex-search' && typeof message.value === 'boolean' )
			{
				await this.context.workspaceState.update( 'seagull.regexSearch', message.value );
			}
			else if( message.type === 'filter-history-enabled' && typeof message.value === 'boolean' )
			{
				this.filterHistoryEnabled = message.value;

				await this.context.workspaceState.update( 'seagull.filterHistoryEnabled', this.filterHistoryEnabled );

				this.sendFilterHistory();
			}
			else if( message.type === 'remember-filter'
				&& typeof message.value === 'string'
				&& this.filterHistoryEnabled == true )
			{
				const query = message.value.trim();

				if( query != '' && this.filterHistory.includes( query ) == false )
				{
					this.filterHistory.push( query );

					if( this.filterHistory.length > this.filterHistoryLimit )
					{
						this.filterHistory.shift();
					}

					await this.context.workspaceState.update( 'seagull.filterHistory', this.filterHistory );

					this.sendFilterHistory();
				}
			}
			else if( message.type === 'delete-filter-history' && typeof message.value === 'string' )
			{
				this.filterHistory = this.filterHistory.filter( query => query !== message.value );

				await this.context.workspaceState.update( 'seagull.filterHistory', this.filterHistory );

				this.sendFilterHistory();
			}
			else if( message.type === 'clear-filter-history' )
			{
				this.filterHistory = [];

				await this.context.workspaceState.update( 'seagull.filterHistory', this.filterHistory );

				this.sendFilterHistory();
			}
			else if( message.type === 'update-filter-history-limit' )
			{
				const limit = Number( message.value );

				if( Number.isSafeInteger( limit ) == true && ( limit >= 10 ) && ( limit <= 999 ) )
				{
					this.filterHistoryLimit = limit;

					if( this.filterHistory.length > limit )
					{
						this.filterHistory = this.filterHistory.slice( -limit );
					}

					await this.context.workspaceState.update( 'seagull.filterHistoryLimit', limit );
					await this.context.workspaceState.update( 'seagull.filterHistory', this.filterHistory );

					this.sendFilterHistory();
				}
			}
			else if( message.type === 'update-counts' )
			{
				const total = Number.isInteger( message.total ) ? Math.max( 0, message.total ) : 0;
				const shown = Number.isInteger( message.shown ) ? Math.max( 0, message.shown ) : 0;

				// Update the view title with the total and filtered symbol counts
				webviewView.title = ( message.filtered == true ) ? ` ${total} items - ${shown}/${total} shown` : ` ${total} items`;
			} else if( message.type === 'copy' )
			{
				const names = Array.isArray( message.names )
					? message.names.filter( ( name : unknown ): name is string => typeof name === 'string' )
                                    : [];

				if( names.length > 0 )
				{
					await vscode.env.clipboard.writeText( names.join( '\n' ) );
				}
			}
			else if( message.type === 'navigate' || message.type === 'references' || message.type === 'call-hierarchy' )
			{
				// Ignore requests for another document
				if( message.uri !== this.documentUri )
				{
					return;
				}

				const uri      = vscode.Uri.parse( message.uri );
				const document = await vscode.workspace.openTextDocument( uri );
				const position = new vscode.Position( message.line, message.character );

				if( message.type === 'references' )
				{
					// Retrieve references and display them in vsCode's native References view
					const locations = await vscode.commands.executeCommand<vscode.Location[]>(
						'vscode.executeReferenceProvider',
						uri,
						position
					);

					if( locations != null && locations.length > 0 )
					{
						await vscode.commands.executeCommand( 'editor.action.showReferences', uri, position, locations );
					}
				}
				else
				{
					const editor = await vscode.window.showTextDocument(
						document,
						{
							preserveFocus : message.type === 'navigate',
							selection     : new vscode.Range( position, position )
						}
					);

					if( message.type === 'call-hierarchy' )
					{
						// Open the native Call Hierarchy view at the selected symbol
						await vscode.commands.executeCommand( 'editor.showCallHierarchy' );
					}
					else
					{
						// Position the target symbol approximately one-third down the editor viewport
						const visibleRanges = editor.visibleRanges;
						const visibleLines  = visibleRanges.length > 0
							? visibleRanges[ visibleRanges.length - 1 ].end.line - visibleRanges[ 0 ].start.line
							: 30;

						const topLine = Math.max( 0, position.line - Math.floor( visibleLines / 3 ) );

						editor.revealRange( new vscode.Range( topLine, 0, topLine, 0 ), vscode.TextEditorRevealType.AtTop );
						editor.revealRange( new vscode.Range( position, position ), vscode.TextEditorRevealType.InCenterIfOutsideViewport );
					}
				}
			}
		} );

		webviewView.onDidChangeVisibility( () =>
		{
			if( webviewView.visible == true )
			{
				// Put focus on the filter
				webviewView.webview.postMessage( { type: 'focusSearch' } );
			}
		} );

		webviewView.webview.html = this.getHtml( webviewView.webview );
	}

	// Store the latest outline symbols and status
	setOutline( symbols: OutlineSymbol[], status: string, documentUri: string ): void
	{
		this.symbols     = symbols;
		this.status      = status;
		this.documentUri = documentUri;

		this.sendSymbols();
	}

	// Update whether properties and fields are hidden inside callable scopes
	setHidePropertiesAndFields( value: boolean ): void
	{
		this.webviewView?.webview.postMessage( { type: 'hide-properties-fields-setting', value } );
	}

	// Convert symbols into data suitable for the Webview
	private convertSymbols( symbols: OutlineSymbol[] ): WebviewSymbol[]
	{
		return symbols.map( symbol => ( {
			name                : symbol.name,
			kind                : symbol.kind,
			detail              : symbol.detail,
			line                : symbol.selectionRange.start.line,
			character           : symbol.selectionRange.start.character,
			children            : this.convertSymbols( symbol.children ),
			rangeStartLine      : symbol.range.start.line,
			rangeStartCharacter : symbol.range.start.character,
			rangeEndLine        : symbol.range.end.line,
			rangeEndCharacter   : symbol.range.end.character
		} ) );
	}

	// Send the saved filter history, its limit to the Webview, and its enabled state
	private sendFilterHistory(): void
	{
		this.webviewView?.webview.postMessage( {
			type    : 'filter-history-setting',
			history : this.filterHistory,
			limit   : this.filterHistoryLimit,
			enabled : this.filterHistoryEnabled
		} );
	}

	// Send the current symbols to the Webview
	private sendSymbols(): void
	{
		if( this.webviewView == null )
		{
			return;
		}

		this.webviewView.webview.postMessage( {
			type    : 'update',
			symbols : this.convertSymbols( this.symbols ),
			status  : this.status,
			uri     : this.documentUri
		} );
	}

	// Highlight the symbol containing the editor position
	setActivePosition( documentUri: string, position: vscode.Position ): void
	{
		if( documentUri !== this.documentUri )
		{
			return;
		}

		this.webviewView?.webview.postMessage( { type: 'selection', line: position.line, character: position.character } );
	}

	// Return the Webview HTML
	private getHtml( webview: vscode.Webview ): string
	{
		const codiconsUri    = webview.asWebviewUri( vscode.Uri.joinPath( this.extensionUri, 'out', 'webview', 'codicons', 'codicon.css' ) );
		const styleUri       = webview.asWebviewUri( vscode.Uri.joinPath( this.extensionUri, 'out', 'webview', 'styles.css' ) );
		const scriptUri      = webview.asWebviewUri( vscode.Uri.joinPath( this.extensionUri, 'out', 'webview', 'main.js' ) );
		const regexWorkerUri = webview.asWebviewUri( vscode.Uri.joinPath( this.extensionUri, 'out', 'webview', 'regex-worker.js' ) );
		const nonce          = this.getNonce();

		return `<!DOCTYPE html>
			<html lang="en">
			<head>
				<meta charset = "UTF-8">
				<meta name    = "viewport" content="width=device-width, initial-scale=1.0">

				<meta http-equiv = "Content-Security-Policy"
					content="default-src 'none'; connect-src ${webview.cspSource}; style-src ${webview.cspSource}; font-src ${webview.cspSource}; script-src 'nonce-${nonce}'; worker-src blob:; object-src 'none'; base-uri 'none';">

				<link href = "${codiconsUri}" rel="stylesheet">
				<link href = "${styleUri}" rel="stylesheet">
			</head>

			<body data-regex-worker="${regexWorkerUri}">
				<div id="outline-container">
					<ul id="outline"></ul>
				</div>

				<div id="tree-actions">
					<button id="implementation-details" class="tree-action" title="Show all implementation details" aria-label="Show all implementation details" aria-pressed="false">
						<span class="codicon codicon-list-tree"></span>
					</button>
					<button id="expand-all" class="tree-action" title="Expand all" aria-label="Expand all">
						<span class="codicon codicon-folder-opened expand-icon"></span>
					</button>
					<button id="collapse-all" class="tree-action" title="Collapse all" aria-label="Collapse all">
						<span class="codicon codicon-folder collapse-icon"></span>
					</button>
					<button id="next-match" class="tree-action" title="Next match" aria-label="Next match">
						<span class="codicon arrows codicon-arrow-down"></span>
					</button>
					<button id="previous-match" class="tree-action" title="Previous match" aria-label="Previous match">
						<span class="codicon arrows codicon-arrow-up"></span>
					</button>
				</div>
				
				<div class="search-container">
					<button id = "filter-history" class="codicon filterHistory codicon-history" title="Filter history" c="Filter history" aria-pressed="false"></button>

					<div class = "search-input-container">
						<input id  = "search" type="text" placeholder="Filter symbols..." />
						<button id = "clear-search" class="codicon codicon-close" title="Clear filter" aria-label="Clear filter"></button>
					</div>

					<button id = "fuzzy-search" class="codicon searchType codicon-search-fuzzy" c aria-pressed="false"></button>
					<button id = "regex-search" class="codicon searchType codicon-regex" title="Regular expression" aria-label="Regular expression" aria-pressed="false"></button>
					<button id = "include-details" class="codicon includeDetails codicon-symbol-parameter" title="Include parameters and details" aria-label="Include parameters and details" aria-pressed="false"></button>

					<div id="history-popup" hidden>
						<div class="history-header">
							<span>Filter history</span>
							<button id="clear-history">Clear all</button>
						</div>

						<div id="history-list"></div>

						<div class="history-footer">
							<label for = "history-limit">Maximum entries</label>
							<input id  = "history-limit" type="number" min="10" max="999" />
						</div>

						<div class="history-controls">
							<label class="history-toggle">
								<span>Enable filter history</span>
								<input id   = "history-enabled" type="checkbox" checked />
								<span class = "toggle-slider"></span>
							</label>
							<span id = "history-status" hidden>Recording paused</span>
							<p id    = "history-explanation" hidden>Existing entries are preserved.<br>New filters won't be recorded.</p>
						</div>
					</div>
				</div>

				<script nonce="${nonce}" src="${scriptUri}"></script>
			</body>
			</html>`;
	}

	// Generate a nonce for the Webview content security policy
	private getNonce(): string
	{
		return randomBytes( 16 ).toString( 'base64' );
	}
}
