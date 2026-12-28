/**
 * CyberClock - Voice Time Announcer (Talking Clock)
 * Builds the sentence in the page. Windows speaks it once through
 * the OS synthesizer. Web Speech only supplies the voice list, and
 * a last-resort fallback that must not select a voice: WebView2
 * reads the sentence twice as soon as one is assigned.
 * Supports natural and cyber/tactical styles in English and Spanish,
 * gender selection (male/female/system), pre-chimes, and volume control.
 */
(function () {
    'use strict';

    let voices = [];
    let voicesLoaded = false;
    const voicesListeners = [];

    function notifyVoicesReady() {
        voicesListeners.forEach(fn => {
            try { fn(voices); } catch (_) {}
        });
    }

    function loadVoices() {
        if (!('speechSynthesis' in window)) return;
        try {
            voices = window.speechSynthesis.getVoices() || [];
            if (voices.length > 0) {
                voicesLoaded = true;
                notifyVoicesReady();
            }
        } catch (_) {}
    }

    if ('speechSynthesis' in window) {
        loadVoices();
        try {
            window.speechSynthesis.onvoiceschanged = () => {
                loadVoices();
            };
        } catch (_) {}
    }

    function getBestVoice(lang, genderPreference, specificName) {
        if (!voices || voices.length === 0) loadVoices();
        if (voices.length === 0) return null;

        if (specificName && specificName !== 'auto') {
            const found = voices.find(v => v.name === specificName);
            if (found) return found;
        }

        // Resolve the stored setting through the registry so six languages each
        // get their own installed voice. A language without one falls back to
        // the full voice list instead of an English-only filter.
        const registry = window.ccLanguages;
        const code = registry
            ? registry.resolveLanguage(lang || 'auto', navigator.language)
            : 'en';
        const prefix = code.toLowerCase();

        const langVoices = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith(prefix));
        const pool = langVoices.length > 0 ? langVoices : voices;

        if (genderPreference === 'female') {
            const femalePatterns = [/female/i, /helena/i, /laura/i, /sabina/i, /zira/i, /jenny/i, /samantha/i, /victoria/i, /monica/i, /paulina/i];
            const f = pool.find(v => femalePatterns.some(p => p.test(v.name)));
            if (f) return f;
        } else if (genderPreference === 'male') {
            const malePatterns = [/male/i, /raul/i, /david/i, /mark/i, /george/i, /guy/i, /jorge/i, /pablo/i];
            const m = pool.find(v => malePatterns.some(p => p.test(v.name)));
            if (m) return m;
        }

        return pool[0] || null;
    }

    /**
     * Announcement sentences come from the catalog, so every shipped language
     * speaks its own wording. Three day buckets keep the Spanish day-part and
     * the English AM/PM reading exact; the other languages use one sentence
     * for the whole day.
     *
     * `lang` is the stored setting ("auto" or a code); the engine resolves it.
     */
    function speak(key, vars) {
        return window.ccI18n ? window.ccI18n.t(key, vars) : key;
    }

    function formatAnnouncementText(hour, minute, lang, style) {
        // Preview a specific language without switching the whole interface:
        // tIn reads one catalog, so no languageChanged listener fires and the
        // open views are not re-rendered in a language the user did not pick.
        const preview = (key, vars) => !window.ccI18n
            ? key
            : (lang && lang !== "auto" ? window.ccI18n.tIn(lang, key, vars) : speak(key, vars));

        const h24 = hour;
        const m = minute;
        const hStr = String(h24).padStart(2, "0");
        const mStr = String(m).padStart(2, "0");

        if (style === "cyber") {
            return preview("voice.speak.cyber", { hour: hStr, minute: mStr });
        }

        let h12 = h24 % 12;
        if (h12 === 0) h12 = 12;

        if (style === "concise") {
            if (m === 0) return preview("voice.speak.conciseOclock", { hour: h12 });
            if (m < 10) return preview("voice.speak.conciseOh", { hour: h12, minute: m });
            return preview("voice.speak.concise", { hour: h12, minute: m });
        }

        // Natural sentence: the day bucket picks the wording, and "one"
        // gets its own form because Spanish and the Romance languages
        // say "es la una" rather than "son las 1".
        const bucket = h24 < 12 ? "Morning" : h24 < 19 ? "Afternoon" : "Evening";
        const minuteKey = m === 0 ? "minuteOclock"
            : m === 15 ? "minuteQuarter"
            : m === 30 ? "minuteHalf"
            : m === 45 ? "minuteThreeQuarters"
            : m < 10 ? "minuteLow"
            : "minute";
        const minuteText = preview(`voice.speak.${minuteKey}`, { minute: m });
        const template = h12 === 1
            ? `voice.speak.naturalOne${bucket}`
            : `voice.speak.natural${bucket}`;
        return preview(template, { hour: h12, minute: minuteText });
    }

    let announceGen = 0;
    let liveUtterance = null;
    let lastAnnounceOccurrence = null;

    // Drop any utterance still queued in WebView2 before speaking a newer
    // request, so a superseded sentence never plays after the new one.
    function cancelQueuedSpeech() {
        try { window.speechSynthesis?.cancel(); } catch (_) {}
    }

    // Speaks any sentence through the same pipe as the time announcement:
    // native synthesizer first (WebView2 duplicates utterances that carry
    // a voice), web speech only as last resort. Sharing announceGen with
    // announce() keeps a time announcement and an alarm from talking over
    // each other; the later request wins.
    function speakText(text, cfg, opts) {
        if (!('speechSynthesis' in window) || !text) return;
        const va = (cfg && cfg.voiceAnnouncer) || {};
        if (cfg && cfg.audioMuted) return;

        const lang = (cfg && cfg.language) || 'auto';
        const voice = getBestVoice(lang, va.voiceGender || 'auto', va.voiceName);
        const gen = ++announceGen;
        cancelQueuedSpeech();

        const doSpeak = () => {
            if (gen !== announceGen) return;
            const volume = Math.max(0, Math.min(1, Number(va.volume ?? 0.85)));
            const voiceName = voice && voice.name ? voice.name : "";
            const fallback = () => {
                if (gen !== announceGen) return;
                const synth = window.speechSynthesis;
                const utter = new SpeechSynthesisUtterance(text);
                if (voice && voice.lang) utter.lang = voice.lang;
                liveUtterance = utter;
                cancelQueuedSpeech();
                try { synth.speak(utter); } catch (_) {}
            };
            if (window.cc && window.cc.speakAnnouncement) {
                window.cc.speakAnnouncement({ text, voiceName, volume }).then((ok) => {
                    if (!ok) fallback();
                }).catch(fallback);
                return;
            }
            fallback();
        };

        const delay = Math.max(0, Number(opts && opts.delayMs) || 0);
        if (delay > 0) setTimeout(doSpeak, delay);
        else doSpeak();
    }

    // Alarm ring sentence: "{Alarm} {name}. {message}" in the announcement
    // language. Legacy auto names ("Alarm 12" as stored) already come out
    // of displayAlarmLabel localized, so they are spoken as-is; a custom
    // name gets the alarm lead-in so it still sounds like an alarm.
    function announceAlarm(cfg, alarm, opts) {
        if (!('speechSynthesis' in window) || !alarm) return;
        const lang = (cfg && cfg.language) || 'auto';
        const word = speak("alarms.notice.title", {});

        let spoken = String(alarm.label || "").trim();
        if (window.ccI18n && window.ccI18n.displayAlarmLabel) {
            spoken = String(window.ccI18n.displayAlarmLabel(spoken)).trim();
        }
        // A legacy name already starts with the localized word; a custom name
        // must not be prefixed with "Alarm" again in a language whose word the
        // user chose as the label.
        if (spoken && !spoken.toLowerCase().startsWith(word.toLowerCase())) spoken = `${word} ${spoken}`;
        if (!spoken) spoken = word;

        const message = String(alarm.message || "").trim();
        const text = message ? `${spoken}. ${message}` : `${spoken}.`;
        speakText(text, cfg, Object.assign({ delayMs: 600 }, opts || {}));
    }

    function announce(cfg, hour, minute, opts) {
        if (!('speechSynthesis' in window)) return;
        const va = (cfg && cfg.voiceAnnouncer) || {};
        if (cfg && cfg.audioMuted) return;

        const now = new Date();
        const h = Number.isInteger(hour) ? hour : now.getHours();
        const m = Number.isInteger(minute) ? minute : now.getMinutes();

        const lang = (cfg && cfg.language) || 'auto';
        const text = formatAnnouncementText(h, m, lang, va.style || 'natural');
        const voice = getBestVoice(lang, va.voiceGender || 'auto', va.voiceName);
        if (opts?.force !== true) {
            const occurrence = String(opts?.occurrence ?? Math.floor(now.getTime() / 60000));
            if (occurrence === lastAnnounceOccurrence) return;
            try {
                // Keep the claim across reloads and restarts during this minute.
                if (localStorage.getItem("cc_voice_claim") === occurrence) return;
                localStorage.setItem("cc_voice_claim", occurrence);
            } catch (_) {}
            lastAnnounceOccurrence = occurrence;
        }
        const gen = ++announceGen;
        cancelQueuedSpeech();

        const doSpeak = () => {
            if (gen !== announceGen) return;
            const volume = Math.max(0, Math.min(1, Number(va.volume ?? 0.85)));
            const voiceName = voice && voice.name ? voice.name : "";
            // WebView2 speaks the sentence twice as soon as an utterance
            // is given a voice. The native synthesizer says it once.
            // The web fallback must not select a voice either.
            const fallback = () => {
                if (gen !== announceGen) return;
                const synth = window.speechSynthesis;
                const utter = new SpeechSynthesisUtterance(text);
                if (voice && voice.lang) utter.lang = voice.lang;
                liveUtterance = utter;
                cancelQueuedSpeech();
                try { synth.speak(utter); } catch (_) {}
            };
            if (window.cc && window.cc.speakAnnouncement) {
                window.cc.speakAnnouncement({ text, voiceName, volume }).then((ok) => {
                    if (!ok) fallback();
                }).catch(fallback);
                return;
            }
            fallback();
        };

        if (va.chimeBefore !== false && window.audioEngine) {
            try {
                window.audioEngine.chime('chime-crystal', (va.volume ?? 0.85) * 0.7);
            } catch (_) {}
            // Crystal's last note starts at 840 ms. Give it a moment before speaking.
            setTimeout(doSpeak, 1050);
        } else {
            doSpeak();
        }
    }

    window.VoiceAnnouncer = {
        announce,
        speakText,
        announceAlarm,
        getVoices: () => {
            if (!voices || voices.length === 0) loadVoices();
            return voices;
        },
        reloadVoices: () => {
            loadVoices();
            notifyVoicesReady();
            return voices;
        },
        onVoicesReady: (cb) => {
            if (typeof cb !== 'function') return;
            voicesListeners.push(cb);
            if (voicesLoaded && voices.length > 0) {
                try { cb(voices); } catch (_) {}
            }
        },
        getBestVoice,
        formatAnnouncementText
    };
})();
