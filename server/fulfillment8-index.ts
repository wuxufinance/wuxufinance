import {liveRuntime} from './payments-live-runtime-index.ts';
Deno.serve(liveRuntime.fulfillment);
