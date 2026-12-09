import * as vscode from "vscode";

// Represents one symbol in the document outline
export interface OutlineSymbol
{
	name: string;
	kind: vscode.SymbolKind;
	detail: string;
	range: vscode.Range;
	selectionRange: vscode.Range;
	children: OutlineSymbol[];
}

// Convert a vsCode document symbol into an outline symbol
export function createOutlineSymbol( symbol: vscode.DocumentSymbol | vscode.SymbolInformation ): OutlineSymbol
{
	// DocumentSymbol provides detail and child symbols
	if( "children" in symbol )
	{
		return {
			name: symbol.name,
			kind: symbol.kind,
			detail: symbol.detail,
			range: symbol.range,
			selectionRange: symbol.selectionRange,
			children: symbol.children.map( createOutlineSymbol ),
		};
	}

	// SymbolInformation has no detail or child symbols
	return {
		name: symbol.name,
		kind: symbol.kind,
		detail: "",
		range: symbol.location.range,
		selectionRange: symbol.location.range,
		children: [],
	};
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
		case vscode.SymbolKind.Function:
		case vscode.SymbolKind.Method:
		case vscode.SymbolKind.Constructor:
			return 'functions';

		case vscode.SymbolKind.Event:
			return 'events';

		case vscode.SymbolKind.Class:
		case vscode.SymbolKind.Struct:
			return 'classes';

		case vscode.SymbolKind.Interface:
			return 'interfaces';

		case vscode.SymbolKind.Enum:
		case vscode.SymbolKind.TypeParameter:
			return 'types';

		case vscode.SymbolKind.Module:
		case vscode.SymbolKind.Namespace:
		case vscode.SymbolKind.Package:
			return 'namespaces';

		case vscode.SymbolKind.Variable:
		case vscode.SymbolKind.Field:
		case vscode.SymbolKind.Property:
			return 'variables';

		case vscode.SymbolKind.Constant:
		case vscode.SymbolKind.EnumMember:
			return 'constants';

		case vscode.SymbolKind.String:
		case vscode.SymbolKind.Number:
		case vscode.SymbolKind.Boolean:
		case vscode.SymbolKind.Array:
		case vscode.SymbolKind.Object:
		case vscode.SymbolKind.Key:
		case vscode.SymbolKind.Null:
			return 'data';

		default:
			return 'other';
	}
}

// Sort symbols recursively without modifying the original arrays
export function sortOutlineSymbols( symbols: OutlineSymbol[], categoryOrder: string[] ): OutlineSymbol[]
{
	return symbols
		.map( symbol => ( {
			...symbol,
			children: sortOutlineSymbols( symbol.children, categoryOrder )
		} ) )
		.sort( ( a, b ) =>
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