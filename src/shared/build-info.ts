/**
 * BUG-R9-14: the product build id (`<version>+src.<12-hex source
 * fingerprint>`), defined by esbuild.config.mjs. Unbundled runs (tests,
 * tooling) report "dev".
 */
declare const __CBM_BUILD_ID__: string | undefined;

export const PRODUCT_BUILD_ID: string =
  typeof __CBM_BUILD_ID__ === "string" ? __CBM_BUILD_ID__ : "dev";
