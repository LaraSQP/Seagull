import esbuild from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import { watch } from "node:fs";

const production       = process.argv.includes( "--production" );
const developmentWatch = process.argv.includes( "--watch" );

const define = { DEBUG: ( production == true ) ? "false" : "true" };

const extensionOptions =
{
	entryPoints : [ "src/extension.ts" ],
	bundle      : true,
	platform    : "node",
	format      : "cjs",
	outfile     : "out/extension.js",
	external    : [ "vscode" ],
	sourcemap   : ( production == false ),
	minify      : production,
	define
};

const webviewOptions = {
	entryPoints : [ "src/webview/main.js" ],
	bundle      : true,
	platform    : "browser",
	format      : "iife",
	outfile     : "out/webview/main.js",
	sourcemap   : ( production == false ),
	minify      : production,
	define
};

const regexWorkerOptions =
{
	entryPoints : [ "src/webview/regex-worker.js" ],
	bundle      : true,
	platform    : "browser",
	format      : "iife",
	outfile     : "out/webview/regex-worker.js",
	sourcemap   : ( production == false ),
	minify      : production,
	define
};

// Copy runtime resources
const copyRuntimeAssets = async () =>
{
	await mkdir( "out/webview/codicons", { recursive: true } );

	await Promise.all( [
		copyFile( "src/webview/styles.css", "out/webview/styles.css" ),
		copyFile( "node_modules/@vscode/codicons/dist/codicon.css", "out/webview/codicons/codicon.css" ),
		copyFile( "node_modules/@vscode/codicons/dist/codicon.ttf", "out/webview/codicons/codicon.ttf" )
	] );
};

// Production or one-time build
if( developmentWatch == false )
{
	await Promise.all( [ esbuild.build( extensionOptions ), esbuild.build( webviewOptions ), esbuild.build( regexWorkerOptions ) ] );

	await copyRuntimeAssets();
}
else
{
	// Development watch
	const extensionContext   = await esbuild.context( extensionOptions );
	const webviewContext     = await esbuild.context( webviewOptions );
	const regexWorkerContext = await esbuild.context( regexWorkerOptions );

	console.log( "[watch] build started" );

	await Promise.all( [ extensionContext.rebuild(), webviewContext.rebuild(), regexWorkerContext.rebuild() ] );

	await copyRuntimeAssets();

	console.log( "[watch] build finished" );

	await Promise.all( [ extensionContext.watch(), webviewContext.watch(), regexWorkerContext.watch() ] );

	// Watch external runtime resources
	const scheduleAssetCopy = ( () =>
	{
		let timer;

		return () =>
		{
			clearTimeout( timer );

			timer = setTimeout( async () =>
			{
				try
				{
					await copyRuntimeAssets();

					console.log( "[watch] Runtime assets copied" );
				}
				catch( error )
				{
					console.error( error );
				}
			}, 100 );
		};
	} )();

	watch( "src/webview", ( event, filename ) =>
	{
		if( ( filename == null ) || ( filename.toString() == "styles.css" ) )
		{
			scheduleAssetCopy();
		}
	} );

	watch( "node_modules/@vscode/codicons/dist", ( event, filename ) =>
	{
		const file = filename?.toString();

		if( ( file == null )
			|| ( file == "codicon.css" )
			|| ( file == "codicon.ttf" ) )
		{
			scheduleAssetCopy();
		}
	} );
}
