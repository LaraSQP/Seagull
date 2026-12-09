import * as vscode from 'vscode';
import { createOutlineSymbols, removeRedundantRoot, sortOutlineSymbols } from './symbol';
import { OutlineProvider } from './outline';
import { DebugLog, InitializeDebugOutput, DisposeDebugOutput } from "./Debug";

// Default sorting order for symbol categories
const DEFAULT_CATEGORY_ORDER =
	[
		'functions',
		'events',
		'classes',
		'interfaces',
		'types',
		'namespaces',
		'variables',
		'constants',
		'data',
		'other'
	];


// Called when the Seagull view is opened
export async function activate( context: vscode.ExtensionContext )
{
	// Offer to add the default settings to the workspace once
	if( vscode.workspace.workspaceFolders != null &&
		context.globalState.get<boolean>( "seagull.offerMade" ) != true )
	{
		const configuration = vscode.workspace.getConfiguration();

		const categoryOrderSetting = configuration.inspect<string[]>(
			'seagull.categoryOrder'
		);

		const hidePropertiesAndFieldsSetting = configuration.inspect<boolean>(
			'seagull.hidePropertiesAndFields'
		);

		// Only offer the setup if at least one setting is missing
		if( categoryOrderSetting?.workspaceValue === undefined ||
			hidePropertiesAndFieldsSetting?.workspaceValue === undefined )
		{
			// Ask the user - the result is undefined if the popup is closed with X
			const choice = await vscode.window.showInformationMessage(
				"Seagull setup: Add the default settings to your workspace settings.json?",
				"Add settings",
				"No thanks"
			);

			// Any answer, including closing the popup, means never ask again
			await context.globalState.update( "seagull.offerMade", true );

			if( choice == "Add settings" )
			{
				// Add the default category order if it is not already configured
				if( categoryOrderSetting?.workspaceValue === undefined )
				{
					await configuration.update(
						'seagull.categoryOrder',
						DEFAULT_CATEGORY_ORDER,
						vscode.ConfigurationTarget.Workspace
					);
				}

				// Add the default implementation detail setting if it is not already configured
				if( hidePropertiesAndFieldsSetting?.workspaceValue === undefined )
				{
					await configuration.update(
						'seagull.hidePropertiesAndFields',
						false,
						vscode.ConfigurationTarget.Workspace
					);
				}
			}
		}
	}

	// Retrieve the configured category order
	const configuration = vscode.workspace.getConfiguration();
	let categoryOrder   = getCategoryOrder( configuration );

	// Initialize the debug output channel
	InitializeDebugOutput();

	// Dispose of the output channel when the extension is deactivated
	context.subscriptions.push( { dispose: DisposeDebugOutput } );

	// Write an activation message and display the output channel
	DebugLog( 'Seagull is now active' );

	// Create the hierarchical outline provider
	const provider = new OutlineProvider( context, context.extensionUri );

	// Register the Outline Webview
	const view = vscode.window.registerWebviewViewProvider( 'seagull.outline', provider );

	// Dispose of the Webview registration when the extension is deactivated
	context.subscriptions.push( view );

	// Identify the latest symbol inspection
	let inspectionId = 0;

	// Track the document currently displayed in the outline
	let currentDocumentUri = '';

	// Debounce document-change inspections
	let changeTimer: ReturnType<typeof setTimeout> | undefined;

	// Retrieve and display symbols from the active document
	const inspectSymbols = async ( editor: vscode.TextEditor ) =>
	{
		// Ignore non-file documents without clearing the current outline
		if( editor.document.uri.scheme !== 'file' )
		{
			return;
		}

		const currentInspection = ++inspectionId;
		const documentUri       = editor.document.uri.toString();

		// Clear the outline only when switching to another document
		if( documentUri !== currentDocumentUri )
		{
			currentDocumentUri = documentUri;

			provider.setOutline( [], 'Waiting for symbols...', documentUri );
		}

		provider.setActivePosition( documentUri, editor.selection.active );

		// Retry with increasing delays while symbols are unavailable
		const retryDelays = [ 0, 500, 1000, 2000, 4000, 8000 ];

		let symbols: ( vscode.DocumentSymbol | vscode.SymbolInformation )[] | undefined;
		let providerFailed = false;

		for( const delay of retryDelays )
		{
			if( delay > 0 )
			{
				await new Promise<void>( ( resolve ) => { setTimeout( resolve, delay ); } );
			}

			// Stop if another inspection has started or the document changed
			if( currentInspection !== inspectionId ||
				vscode.window.activeTextEditor?.document.uri.toString() !== documentUri )
			{
				return;
			}

			// Request symbols from the active document's symbol provider
			try
			{
				symbols = await vscode.commands.executeCommand<
					( vscode.DocumentSymbol | vscode.SymbolInformation )[] | undefined
				>( 'vscode.executeDocumentSymbolProvider', editor.document.uri );

				providerFailed = false;
			}
			catch
			{
				// Keep retrying if the symbol provider fails
				providerFailed = true;

				DebugLog( 'Symbol provider failed' );
			}

			// Stop if this inspection has become outdated
			if( currentInspection !== inspectionId ||
				vscode.window.activeTextEditor?.document.uri.toString() !== documentUri )
			{
				return;
			}

			DebugLog( `Symbols found: ${symbols?.length ?? 0}` );

			// Stop retrying once symbols become available
			if( symbols != null && symbols.length > 0 )
			{
				break;
			}
		}

		// Ignore results from an outdated inspection
		if( currentInspection !== inspectionId )
		{
			return;
		}

		// Convert symbols into Seagull's model within the configured limits
		const result = createOutlineSymbols( symbols ?? [] );

		// Remove a redundant root and sort the resulting hierarchy
		const roots  = removeRedundantRoot( result.symbols );
		const sorted = sortOutlineSymbols( roots, categoryOrder );

		// Update the Webview and display an appropriate status
		let status = '';

		if( result.truncated == true )
		{
			status = 'Outline truncated (maximum of 10,000 symbols or 100 levels)';
		}
		else if( providerFailed == true )
		{
			status = 'Unable to retrieve symbols';
		}
		else if( result.symbols.length == 0 )
		{
			status = 'No symbols found';
		}

		provider.setOutline( sorted, status, documentUri );
	};

	// Inspect the document that is already active, if any
	const editor = vscode.window.activeTextEditor;

	if( editor != null )
	{
		void inspectSymbols( editor );
	}

	// Inspect documents whenever the active editor changes
	context.subscriptions.push( vscode.window.onDidChangeActiveTextEditor( ( editor ) =>
	{
		if( editor != null )
		{
			void inspectSymbols( editor );
		}
		else
		{
			// Invalidate any pending inspection
			inspectionId++;
		}
	} ) );

	// Refresh the outline when the active document changes
	context.subscriptions.push( vscode.workspace.onDidChangeTextDocument( ( event ) =>
	{
		const editor = vscode.window.activeTextEditor;

		// Only monitor changes to the active file
		if( editor == null ||
			event.document.uri.scheme !== 'file' ||
			event.document.uri.toString() !== editor.document.uri.toString() )
		{
			return;
		}

		// Cancel the previous pending refresh
		if( changeTimer != null )
		{
			clearTimeout( changeTimer );
		}

		// Wait briefly for typing to settle before inspecting symbols
		changeTimer = setTimeout( () =>
		{
			const activeEditor = vscode.window.activeTextEditor;

			if( activeEditor != null &&
				activeEditor.document.uri.toString() === event.document.uri.toString() )
			{
				void inspectSymbols( activeEditor );
			}
		}, 300 );
	} ) );

	// Refresh the outline when relevant Seagull settings change
	context.subscriptions.push( vscode.workspace.onDidChangeConfiguration( event =>
	{
		const categoryOrderChanged           = event.affectsConfiguration( 'seagull.categoryOrder' );
		const hidePropertiesAndFieldsChanged = event.affectsConfiguration( 'seagull.hidePropertiesAndFields' );

		if( ( categoryOrderChanged == false ) && ( hidePropertiesAndFieldsChanged == false ) )
		{
			return;
		}

		// Update the implementation detail filter
		if( hidePropertiesAndFieldsChanged == true )
		{
			const hidePropertiesAndFields = vscode.workspace.getConfiguration().get<boolean>(
				'seagull.hidePropertiesAndFields',
				false
			);

			provider.setHidePropertiesAndFields( hidePropertiesAndFields );
		}

		// Reinspect the active document when the category order changes
		if( categoryOrderChanged == true )
		{
			categoryOrder = getCategoryOrder( vscode.workspace.getConfiguration() );

			const editor = vscode.window.activeTextEditor;

			if( editor != null )
			{
				void inspectSymbols( editor );
			}
		}
	} ) );

	// Update the selected outline entry when the editor cursor moves
	context.subscriptions.push( vscode.window.onDidChangeTextEditorSelection( event =>
	{
		provider.setActivePosition( event.textEditor.document.uri.toString(), event.selections[ 0 ].active );
	} ) );
}

// Retrieve and validate the configured category order
function getCategoryOrder( configuration: vscode.WorkspaceConfiguration ): string[]
{
	const savedOrder = configuration.get<unknown>( 'seagull.categoryOrder' );

	const validOrder = Array.isArray( savedOrder )
		? savedOrder.filter( ( category ): category is string =>
			typeof category === 'string' && DEFAULT_CATEGORY_ORDER.includes( category ) )
		: [];

	return [
		...new Set( validOrder ),
		...DEFAULT_CATEGORY_ORDER.filter( category => validOrder.includes( category ) == false )
	];
}

// Called when the extension is deactivated
export function deactivate() { }

