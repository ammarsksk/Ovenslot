# Dashboard assets

The artwork in art.js is drawn directly on a pixel grid. The local demo runs with `npm run dashboard:preview` and skips authentication. Production uses the deployed Cognito pool and client with SRP. Extra challenges and recovery use the existing hosted AWS sign-in flow.

The site serves its fonts and browser library locally. No build step is needed to run the dashboard.

- jersey.woff2 comes from @fontsource/jersey-10 5.3.1, files/jersey-10-latin-400-normal.woff2.
- symbols.woff supplies two original pixel glyphs for the rupee and sign-in arrow missing from the Jersey Latin subset.
- nunito.woff2 comes from @fontsource-variable/nunito-sans 5.3.1, files/nunito-sans-latin-wght-normal.woff2.
- cognito.js bundles amazon-cognito-identity-js 10.0.4. To rebuild, install this dependency and esbuild in a temporary directory. Create auth.js with the following export, run the command below, then copy the bundle into dashboard with the package LICENSE and NOTICE.

```js
export { CognitoAuth, inMemoryStorageAdapter } from 'amazon-cognito-identity-js';
```

```sh
npx esbuild auth.js --bundle --format=esm --minify --outfile=cognito.js
```
