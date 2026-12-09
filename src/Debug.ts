import * as vscode from "vscode";

// Create Seagull's dedicated output channel
let output: vscode.OutputChannel | null = null;

// Shows the debug output channel
export function ShowDebugOutput(): void
{
	if( DEBUG === true )
	{
		output ??= vscode.window.createOutputChannel( "Seagull" );
		output.show( true );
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