// Evaluate regular expressions away from the Webview's main thread
self.addEventListener( 'message', event =>
{
	const { id, query, symbols } = event.data;

	try
	{
		const regex   = new RegExp( query, 'i' );
		const matches = [];

		for( const symbol of symbols )
		{
			if( ( regex.test( symbol.name ) == true )
				|| ( regex.test( symbol.detail ) == true ) )
			{
				matches.push( symbol.id );
			}
		}

		self.postMessage( { id, matches } );
	}
	catch( error )
	{
		self.postMessage( { id, error: 'Invalid regular expression' } );
	}
} );