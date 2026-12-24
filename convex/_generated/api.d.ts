/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as brain from "../brain.js";
import type * as crons from "../crons.js";
import type * as lib_concepts from "../lib/concepts.js";
import type * as lib_diagnose from "../lib/diagnose.js";
import type * as lib_models from "../lib/models.js";
import type * as lib_partners from "../lib/partners.js";
import type * as lib_prompts from "../lib/prompts.js";
import type * as lib_rational from "../lib/rational.js";
import type * as lib_samples from "../lib/samples.js";
import type * as lib_verifier from "../lib/verifier.js";
import type * as store from "../store.js";
import type * as worksheets from "../worksheets.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  brain: typeof brain;
  crons: typeof crons;
  "lib/concepts": typeof lib_concepts;
  "lib/diagnose": typeof lib_diagnose;
  "lib/models": typeof lib_models;
  "lib/partners": typeof lib_partners;
  "lib/prompts": typeof lib_prompts;
  "lib/rational": typeof lib_rational;
  "lib/samples": typeof lib_samples;
  "lib/verifier": typeof lib_verifier;
  store: typeof store;
  worksheets: typeof worksheets;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
