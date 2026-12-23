// Copyright (c) 2026, pipedog contributors
// SPDX-License-Identifier: BSD-2-Clause
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
/**
 * eSpeak NG compiled to WebAssembly (`@echogarden/espeak-ng-emscripten`).
 *
 * The Emscripten build is an optional peer dependency (GPL-3.0, about 25 MB
 * with its voice data), imported on first use through a computed specifier so
 * bundlers leave it alone and importing this module costs nothing. One module
 * instance is shared by the whole process: espeak-ng keeps global state, and
 * its data takes ~24 MB of WebAssembly memory.
 *
 * espeak-ng is not reentrant, but every call here is synchronous, so in JS no
 * two phonemizations can interleave (no lock needed, unlike the Python
 * wrappers, which lock around their threads).
 */
import { isEndOfSentence, splitClauses, terminatorPunctuation } from "./clause.js";
// Held in a variable so bundlers leave the import alone (optional peer).
const ESPEAK_NG_EMSCRIPTEN = "@echogarden/espeak-ng-emscripten";
const decoder = new TextDecoder();
/**
 * eSpeak NG: voices and text-to-phoneme conversion.
 *
 * Create one with `getEspeakNG()` (shared) or `loadEspeakNG()`.
 */
export class EspeakNG {
    #module;
    #worker;
    #voices = null;
    #currentVoice = null;
    /** Wrap an initialized `@echogarden/espeak-ng-emscripten` module. */
    constructor(module) {
        this.#module = module;
        this.#worker = new this.#module.eSpeakNGWorker();
    }
    #cString(ptr) {
        const heap = this.#module.HEAPU8;
        let end = ptr;
        while (heap[end] !== 0)
            end++;
        return decoder.decode(heap.subarray(ptr, end));
    }
    /** Every voice in the data, in espeak-ng's order (`espeak_ListVoices`). */
    get voices() {
        if (this.#voices)
            return this.#voices;
        const voices = [];
        const heap8 = this.#module.HEAPU8;
        for (let i = 0;; i++) {
            const v = this.#worker.get_voices(i);
            if (!v || v.ptr === 0)
                break;
            // espeak_VOICE is { name, languages, identifier, ... }; `languages` is a
            // run of <priority byte><language>\0 entries ending with a zero byte.
            let p = this.#module.HEAPU32[(v.ptr + 4) >> 2];
            const languages = [];
            while (p && heap8[p] !== 0) {
                const priority = heap8[p];
                let end = p + 1;
                while (heap8[end] !== 0)
                    end++;
                languages.push({ priority, language: decoder.decode(heap8.subarray(p + 1, end)) });
                p = end + 1;
            }
            voices.push({
                name: v.get_name(),
                identifier: v.get_identifier(),
                languages,
                gender: v.get_gender(),
                age: v.get_age(),
            });
        }
        this.#voices = voices;
        return voices;
    }
    /**
     * The voice for a language code, as Python's `phonemizer` picks it: the
     * first voice whose main (first) language is `language`, skipping mbrola
     * voices. So `en-us` is `gmw/en-US`, `fr-fr` is `roa/fr` and `cmn` is
     * `sit/cmn`, while bare `fr` has no voice.
     */
    voiceForLanguage(language) {
        const code = language.toLowerCase();
        for (const voice of this.voices) {
            if (voice.identifier.replace(/\\/g, "/").startsWith("mb/"))
                continue;
            if (voice.languages[0]?.language === code)
                return voice;
        }
        return null;
    }
    /** The language codes `voiceForLanguage()` accepts (`phonemizer`'s supported languages). */
    supportedLanguages() {
        const out = new Set();
        for (const voice of this.voices) {
            const first = voice.languages[0]?.language;
            if (first)
                out.add(first);
        }
        return [...out];
    }
    /**
     * Select a voice (`espeak_SetVoiceByName`).
     *
     * @param voice A voice name or file (`en-us`, `gmw/en-US`, `fr`), or with
     *   `by: "language"` a language code resolved like `voiceForLanguage()`.
     * @param options.by `name` (default) tries the name first and falls back to
     *   the language lists; `language` resolves the language code only.
     * @throws If no such voice exists.
     */
    setVoice(voice, options = {}) {
        const key = `${options.by ?? "name"}:${voice}`;
        if (this.#currentVoice === key)
            return;
        if (options.by === "language") {
            const found = this.voiceForLanguage(voice);
            if (!found)
                throw new Error(`language "${voice}" is not supported by the espeak backend`);
            if (this.#worker.set_voice(found.identifier) !== 0) {
                throw new Error(`failed to load voice "${voice}"`);
            }
        }
        else if (this.#worker.set_voice(voice) !== 0) {
            // Not a voice name or file; take the best voice listing it as a language.
            const code = voice.toLowerCase();
            let best = null;
            for (const v of this.voices) {
                if (v.identifier.startsWith("mb/"))
                    continue;
                for (const l of v.languages) {
                    if (l.language === code && (!best || l.priority < best.priority)) {
                        best = { identifier: v.identifier, priority: l.priority };
                    }
                }
            }
            if (!best || this.#worker.set_voice(best.identifier) !== 0) {
                this.#currentVoice = null;
                throw new Error(`Failed to set voice: ${voice}`);
            }
        }
        this.#currentVoice = key;
    }
    /**
     * Phonemes of `text` for the current voice, one string per clause, as
     * `espeak_TextToPhonemes()` returns them (punctuation is dropped; words are
     * separated by spaces; language switches appear as `(en)` flags).
     */
    textToPhonemes(text, options = {}) {
        const raw = this.#rawTextToPhonemes(text, options.ipa ?? true);
        const sep = options.phonemeSeparator ?? "";
        return raw.map((clause) => (sep === "_" ? clause : clause.replaceAll("_", sep)));
    }
    /**
     * `espeak_TextToPhonemes()` with espeak's `_` phoneme separator, split into
     * clauses. Empty clauses are dropped.
     */
    #rawTextToPhonemes(text, ipa) {
        const result = this.#worker.text_to_phonemes(text, ipa ? 1 : 0);
        const ptr = result.ptr;
        let s;
        try {
            s = this.#cString(ptr);
        }
        finally {
            // The glue returns a heap copy of the result.
            this.#module._free(ptr);
        }
        // The glue joins the clauses with " | ".
        return s.split(" | ").filter((clause) => clause.length > 0);
    }
    /**
     * Phonemes of `text` per clause, with the punctuation that ended each one:
     * what Piper gets from `espeak_TextToPhonemesWithTerminator()` (IPA, no
     * phoneme separator).
     *
     * The WebAssembly build has no terminator API, so the clauses are found by
     * `splitClauses()` and each is phonemized on its own. If espeak splits a
     * clause further (very long clauses), its parts are joined with a space.
     */
    textToPhonemesWithTerminator(text) {
        return splitClauses(text).map((clause) => {
            const phonemes = this.#rawTextToPhonemes(clause.text, true)
                .map((part) => part.replaceAll("_", ""))
                .join(" ");
            return {
                phonemes,
                punctuation: terminatorPunctuation(clause.terminator),
                terminator: clause.terminator,
                endOfSentence: isEndOfSentence(clause.terminator),
            };
        });
    }
}
/** Import `@echogarden/espeak-ng-emscripten`, or throw a helpful error if it is not installed. */
export async function importEspeakNGFactory() {
    try {
        const mod = (await import(__rewriteRelativeImportExtension(ESPEAK_NG_EMSCRIPTEN)));
        return mod.default;
    }
    catch (e) {
        throw new Error(`@echogarden/espeak-ng-emscripten is not installed (${e instanceof Error ? e.message : String(e)}); ` +
            "add it with `bun add @echogarden/espeak-ng-emscripten` / `npm i @echogarden/espeak-ng-emscripten` " +
            "(GPL-3.0, eSpeak NG compiled to WebAssembly)");
    }
}
/** Load a new eSpeak NG instance (a separate WebAssembly module and ~24 MB of data). */
export async function loadEspeakNG(options = {}) {
    const factory = options.factory ?? (await importEspeakNGFactory());
    return new EspeakNG(await factory());
}
let shared = null;
/**
 * The process-wide eSpeak NG instance, loaded on first use. A failed load is
 * not cached, so the next call retries.
 */
export function getEspeakNG() {
    if (!shared) {
        const loading = loadEspeakNG();
        shared = loading;
        loading.catch(() => {
            if (shared === loading)
                shared = null;
        });
    }
    return shared;
}
//# sourceMappingURL=espeak.js.map