import * as vscode from 'vscode';

// Create Seagull's dedicated output channel
let output: vscode.OutputChannel | null = null;

// Initialize the debug output channel
export function InitializeDebugOutput(): void
{
	if( DEBUG === true )
	{
		output ??= vscode.window.createOutputChannel( "Seagull" );
	}
}


// Disposes of the debug output channel
export function DisposeDebugOutput(): void
{
	output?.dispose();
	output = null;
}

// Writes a debug message to the Seagull output channel
export function DebugLog( ...message: string[] ): void
{
	if( DEBUG === true )
	{
		output?.appendLine( message.join( " " ) );
	}
}

// Handles debug messages received from the webview
export function HandleWebviewDebug( message: string ): void
{
	DebugLog( `[Webview] ${message}` );
}