import assert from "node:assert/strict";
import test from "node:test";
import { getLocale,supportedLocales } from "../scripts/lib/locales.ts";
test("deep-freezes all locale data",()=>{assert.deepEqual(supportedLocales,["pt-BR","en-US","es-AR"]);for(const l of supportedLocales)assert.ok(Object.isFrozen(getLocale(l).safeErrors));assert.throws(()=>{(supportedLocales as any)[0]="x";},/read only/i);assert.throws(()=>{(getLocale("pt-BR").safeErrors as any).summary_create_failed="x";},/read only/i);assert.deepEqual([getLocale("pt-BR").verdict,getLocale("en-US").summaryLink,getLocale("es-AR").safeErrors.summary_create_failed],["Veredito","View the full review summary","No se pudo crear el resumen de la revisión."]);});
