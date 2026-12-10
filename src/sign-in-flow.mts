export function authErrorText(error: any): string{
 const messages: Record<string, string>={
  'auth/popup-blocked':'Your browser blocked Google sign-in. Allow popups for this site, then tap Continue with Google again.',
  'auth/popup-closed-by-user':'Google sign-in was closed. You can try again.',
  'auth/cancelled-popup-request':'A Google sign-in is already open. Finish it before trying again.',
  'auth/network-request-failed':'Google sign-in could not connect. Check your connection and try again.',
  'auth/unauthorized-domain':'Google sign-in is not turned on for this web address yet.',
  'auth/web-storage-unsupported':'Your browser is blocking sign-in storage. Open this site in your regular browser and allow site storage.',
  'auth/operation-not-supported-in-this-environment':'Open this site in Chrome or Safari to sign in. Some in-app browsers cannot open Google sign-in.'
 };
 return messages[error?.code]||'Google sign-in could not finish. Try again, or open this site in Chrome or Safari if you are inside another app.';
}

export async function loginAndRefresh<A>(client: {signIn(): Promise<unknown>},{refreshSession,refreshAccount}: {refreshSession(): Promise<void>; refreshAccount(): Promise<A>}): Promise<{account: A | null; accountError: unknown}>{
 // Invoke the popup before any await, while the button tap still counts as a user gesture.
 await client.signIn();
 try{await refreshSession();return {account:await refreshAccount(),accountError:null};}
 catch(accountError){return {account:null,accountError};}
}
