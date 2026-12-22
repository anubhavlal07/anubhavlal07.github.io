/* ─── Visitor Analytics Collector ─── */
/* Silently collects comprehensive browser/device/network data and sends to Supabase */

(function () {
    "use strict";

    const SUPABASE_URL = "https://fsqmrtxeubguzviixniq.supabase.co";
    const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzcW1ydHhldWJndXp2aWl4bmlxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkzMzk1NTksImV4cCI6MjA4NDkxNTU1OX0.Lw3mH4Io_RWJaCSj_Cg27HaNFfEf53vJtHFf2XV1_pk";
    const ANALYTICS_SOURCE = window.__analyticsSource || "portfolio";

    /* ═══════════════════════════════════════════
       IDENTITY SPINE
       visitor_id — permanent, identifies the person across every visit
       session_id — 30-minute rolling window, identifies one visit
       ═══════════════════════════════════════════ */
    const VISITOR_KEY = "__analytics_visitor_id";
    const SESSION_KEY = "__analytics_session_id";
    const SESSION_EXP_KEY = "__analytics_session_exp";
    const SESSION_TIMEOUT = 30 * 60 * 1000; // 30 minutes
    const MIN_VISIT_MS = 5000;

    // localStorage throws outright in some privacy modes — never let it break analytics
    const store = {
        get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
        remove: function (k) { try { localStorage.removeItem(k); } catch (e) { } },
    };

    const OPT_OUT_KEY = "__analytics_opt_out";
    const params = new URLSearchParams(window.location.search);
    if (params.has("notrack") || params.has("track")) {
        if (params.has("notrack")) store.set(OPT_OUT_KEY, "1");
        else store.remove(OPT_OUT_KEY);
        params.delete("notrack");
        params.delete("track");
        const query = params.toString();
        try {
            history.replaceState(history.state, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
        } catch (e) { }
    }
    if (store.get(OPT_OUT_KEY) === "1") return;

    function newId(prefix) {
        if (crypto.randomUUID) return crypto.randomUUID();
        return prefix + Math.random().toString(36).substring(2) + Date.now().toString(36);
    }

    // ─── visitor_id: written once, never expires ───
    let visitorId = store.get(VISITOR_KEY);
    if (!visitorId) {
        visitorId = newId("v_");
        store.set(VISITOR_KEY, visitorId);
    }

    // ─── session_id: rolls over after 30 minutes idle ───
    let sessionId = store.get(SESSION_KEY);
    let sessionExp = store.get(SESSION_EXP_KEY);
    let isExistingSession = false;

    if (sessionId && sessionExp && Date.now() < parseInt(sessionExp, 10)) {
        isExistingSession = true;
        store.set(SESSION_EXP_KEY, Date.now() + SESSION_TIMEOUT);
    } else {
        sessionId = newId("s_");
        store.set(SESSION_KEY, sessionId);
        store.set(SESSION_EXP_KEY, Date.now() + SESSION_TIMEOUT);
    }

    // Store geolocation globally for weather command
    window.__visitorGeo = null;

    /* ═══════════════════════════════════════════
       DEVICE INFO
       ═══════════════════════════════════════════ */
    function collectDeviceInfo() {
        const nav = navigator;
        return {
            userAgent: nav.userAgent || "",
            platform: nav.platform || "",
            vendor: nav.vendor || "",
            mobile: /Mobi|Android|iPhone|iPad/i.test(nav.userAgent),
            touchPoints: nav.maxTouchPoints || 0,
            screenWidth: screen.width,
            screenHeight: screen.height,
            screenAvailWidth: screen.availWidth,
            screenAvailHeight: screen.availHeight,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            outerWidth: window.outerWidth,
            outerHeight: window.outerHeight,
            pixelRatio: window.devicePixelRatio || 1,
            colorDepth: screen.colorDepth,
            pixelDepth: screen.pixelDepth,
            deviceMemory: nav.deviceMemory || null,
            hardwareConcurrency: nav.hardwareConcurrency || null,
            maxTouchPoints: nav.maxTouchPoints || 0,
        };
    }

    /* ═══════════════════════════════════════════
       USER-AGENT CLIENT HINTS (device model, OS version, architecture)
       ═══════════════════════════════════════════ */
    async function collectClientHints() {
        try {
            const uaData = navigator.userAgentData;
            if (!uaData) return null;

            const hints = {
                brands: uaData.brands || [],
                mobile: uaData.mobile,
                platform: uaData.platform || null,
            };

            // Request high-entropy values (model, OS version, CPU arch)
            if (uaData.getHighEntropyValues) {
                try {
                    const he = await uaData.getHighEntropyValues([
                        "model",
                        "platformVersion",
                        "architecture",
                        "bitness",
                        "fullVersionList",
                        "wow64",
                        "formFactor",
                    ]);
                    hints.model = he.model || null;
                    hints.platformVersion = he.platformVersion || null;
                    hints.architecture = he.architecture || null;
                    hints.bitness = he.bitness || null;
                    hints.wow64 = he.wow64 || false;
                    hints.formFactor = he.formFactor || null;
                    hints.fullVersionList = he.fullVersionList || [];
                } catch (e) {
                    // Some values may be restricted
                }
            }
            return hints;
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       GPU INFO (WebGL renderer)
       ═══════════════════════════════════════════ */
    function collectGPUInfo() {
        try {
            const canvas = document.createElement("canvas");
            const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
            if (!gl) return null;

            const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
            const gpu = {
                vendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : null,
                renderer: debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null,
                version: gl.getParameter(gl.VERSION),
                shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
                maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
                maxViewportDims: gl.getParameter(gl.MAX_VIEWPORT_DIMS),
                maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
                aliasedPointRange: gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE),
                supportedExtensions: gl.getSupportedExtensions() ? gl.getSupportedExtensions().length : 0,
            };

            // Check WebGL2
            const gl2 = canvas.getContext("webgl2");
            gpu.webgl2 = !!gl2;

            return gpu;
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       BROWSER CAPABILITIES
       ═══════════════════════════════════════════ */
    function browserName(ua) {
        if (/Instagram/i.test(ua)) return "Instagram";
        if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "Facebook";
        if (/LinkedInApp/i.test(ua)) return "LinkedIn";
        if (/Edg(e|A|iOS)?\//.test(ua)) return "Microsoft Edge";
        if (/OPR\/|OPT\/|Opera/.test(ua)) return "Opera";
        if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
        if (/Firefox\/|FxiOS/.test(ua)) return "Firefox";
        if (/CriOS|Chrome\//.test(ua)) return "Google Chrome";
        if (/Version\/[\d.]+.*Safari\//.test(ua)) return "Safari";
        if (/(iPhone|iPad|iPod).*AppleWebKit/.test(ua)) return "iOS WebView";
        return null;
    }

    function collectBrowserInfo() {
        const nav = navigator;
        return {
            name: browserName(nav.userAgent || ""),
            language: nav.language || "",
            languages: nav.languages ? Array.from(nav.languages) : [],
            cookieEnabled: nav.cookieEnabled,
            doNotTrack: nav.doNotTrack || null,
            globalPrivacyControl: nav.globalPrivacyControl || null,
            pdfViewerEnabled: nav.pdfViewerEnabled || false,
            onLine: nav.onLine,
            webdriver: nav.webdriver || false,
            serviceWorker: !!nav.serviceWorker,
            bluetooth: !!nav.bluetooth,
            usb: !!nav.usb,
            mediaDevices: !!nav.mediaDevices,
            geolocation: !!nav.geolocation,
            clipboard: !!nav.clipboard,
            credentials: !!nav.credentials,
            wakeLock: !!nav.wakeLock,
            share: !!nav.share,
            vibrate: !!nav.vibrate,
            webkitTemporaryStorage: !!nav.webkitTemporaryStorage,
        };
    }

    /* ═══════════════════════════════════════════
       NETWORK / CONNECTION
       ═══════════════════════════════════════════ */
    function collectConnectionInfo() {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (!conn) return null;
        return {
            effectiveType: conn.effectiveType || null,
            downlink: conn.downlink || null,
            downlinkMax: conn.downlinkMax || null,
            rtt: conn.rtt || null,
            saveData: conn.saveData || false,
            type: conn.type || null,
        };
    }

    /* ═══════════════════════════════════════════
       BATTERY
       ═══════════════════════════════════════════ */
    async function collectBatteryInfo() {
        try {
            if (!navigator.getBattery) return null;
            const battery = await navigator.getBattery();
            return {
                charging: battery.charging,
                level: Math.round(battery.level * 100),
                chargingTime: battery.chargingTime === Infinity ? null : battery.chargingTime,
                dischargingTime: battery.dischargingTime === Infinity ? null : battery.dischargingTime,
            };
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       PERFORMANCE TIMING
       ═══════════════════════════════════════════ */
    function collectPerformanceInfo() {
        try {
            const perf = {};

            // Navigation timing
            if (performance.getEntriesByType) {
                const navEntries = performance.getEntriesByType("navigation");
                if (navEntries.length > 0) {
                    const nav = navEntries[0];
                    perf.dnsLookup = Math.round(nav.domainLookupEnd - nav.domainLookupStart);
                    perf.tcpConnect = Math.round(nav.connectEnd - nav.connectStart);
                    perf.ttfb = Math.round(nav.responseStart - nav.requestStart);
                    perf.responseTime = Math.round(nav.responseEnd - nav.responseStart);
                    perf.domInteractive = Math.round(nav.domInteractive - nav.startTime);
                    perf.domContentLoaded = Math.round(nav.domContentLoadedEventEnd - nav.startTime);
                    perf.pageLoad = Math.round(nav.loadEventEnd - nav.startTime);
                    perf.transferSize = nav.transferSize || null;
                    perf.encodedBodySize = nav.encodedBodySize || null;
                    perf.decodedBodySize = nav.decodedBodySize || null;
                    perf.protocol = nav.nextHopProtocol || null;
                    perf.redirectCount = nav.redirectCount || 0;
                }
            }

            // Paint timing
            if (performance.getEntriesByType) {
                const paintEntries = performance.getEntriesByType("paint");
                paintEntries.forEach(function (entry) {
                    if (entry.name === "first-paint") perf.firstPaint = Math.round(entry.startTime);
                    if (entry.name === "first-contentful-paint") perf.firstContentfulPaint = Math.round(entry.startTime);
                });
            }

            // Resource count
            if (performance.getEntriesByType) {
                const resources = performance.getEntriesByType("resource");
                perf.resourceCount = resources.length;
                perf.totalTransferSize = resources.reduce(function (sum, r) { return sum + (r.transferSize || 0); }, 0);
            }

            // Memory (Chrome)
            if (performance.memory) {
                perf.jsHeapSizeLimit = performance.memory.jsHeapSizeLimit;
                perf.totalJSHeapSize = performance.memory.totalJSHeapSize;
                perf.usedJSHeapSize = performance.memory.usedJSHeapSize;
            }

            return perf;
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       STORAGE ESTIMATE
       ═══════════════════════════════════════════ */
    async function collectStorageInfo() {
        try {
            if (!navigator.storage || !navigator.storage.estimate) return null;
            const est = await navigator.storage.estimate();
            return {
                quota: est.quota || null,
                usage: est.usage || null,
                percentUsed: est.quota ? Math.round((est.usage / est.quota) * 10000) / 100 : null,
            };
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       PERMISSIONS STATE
       ═══════════════════════════════════════════ */
    async function collectPermissions() {
        try {
            if (!navigator.permissions) return null;
            const permNames = ["notifications", "camera", "microphone", "geolocation", "persistent-storage", "accelerometer", "gyroscope", "magnetometer", "clipboard-read", "clipboard-write"];
            const results = {};
            for (const name of permNames) {
                try {
                    const status = await navigator.permissions.query({ name: name });
                    results[name] = status.state;
                } catch (e) {
                    // Permission not supported — skip
                }
            }
            return Object.keys(results).length > 0 ? results : null;
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       CANVAS FINGERPRINT (hash-based, not tracking pixels)
       ═══════════════════════════════════════════ */
    function collectCanvasFingerprint() {
        try {
            const canvas = document.createElement("canvas");
            canvas.width = 200;
            canvas.height = 50;
            const ctx = canvas.getContext("2d");
            if (!ctx) return null;

            // Draw a variety of shapes and text
            ctx.textBaseline = "top";
            ctx.font = "14px 'Arial'";
            ctx.fillStyle = "#f60";
            ctx.fillRect(125, 1, 62, 20);
            ctx.fillStyle = "#069";
            ctx.fillText("Cwm fjordbank", 2, 15);
            ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
            ctx.fillText("glyphs vext quiz", 4, 30);

            // Convert to data URL and hash it
            const dataUrl = canvas.toDataURL();
            let hash = 0;
            for (let i = 0; i < dataUrl.length; i++) {
                const char = dataUrl.charCodeAt(i);
                hash = ((hash << 5) - hash) + char;
                hash = hash & hash; // 32-bit int
            }
            return hash.toString(16);
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       FONT METRICS (rendered text widths vary with the installed font set)
       ═══════════════════════════════════════════ */
    function collectFontMetrics() {
        try {
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            if (!ctx) return "";

            const baselines = ["monospace", "sans-serif", "serif"];
            const probes = ["Arial", "Verdana", "Times New Roman", "Courier New", "Georgia",
                "Garamond", "Comic Sans MS", "Trebuchet MS", "Impact", "Tahoma",
                "Segoe UI", "Roboto", "Helvetica Neue", "Calibri", "Cambria"];

            const widths = [];
            baselines.forEach(function (base) {
                probes.forEach(function (font) {
                    ctx.font = "72px '" + font + "'," + base;
                    widths.push(Math.round(ctx.measureText("mmmMMMwwwWWW@@@").width));
                });
            });
            return widths.join(",");
        } catch (e) {
            return "";
        }
    }

    /* ═══════════════════════════════════════════
       AUDIO FINGERPRINT (DSP output varies by audio stack)
       ═══════════════════════════════════════════ */
    async function collectAudioFingerprint() {
        try {
            const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
            if (!Ctx) return "";

            const ctx = new Ctx(1, 5000, 44100);
            const osc = ctx.createOscillator();
            osc.type = "triangle";
            osc.frequency.value = 10000;

            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -50;
            comp.knee.value = 40;
            comp.ratio.value = 12;
            comp.attack.value = 0;
            comp.release.value = 0.25;

            osc.connect(comp);
            comp.connect(ctx.destination);
            osc.start(0);

            const buffer = await ctx.startRendering();
            const data = buffer.getChannelData(0);
            let sum = 0;
            for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i]);
            return sum.toString();
        } catch (e) {
            return "";
        }
    }

    /* ═══════════════════════════════════════════
       COMPOSITE DEVICE FINGERPRINT (SHA-256)
       Recovery signal for when localStorage is cleared — lets a returning
       visitor be re-linked to an earlier visitor_id during analysis.
       ═══════════════════════════════════════════ */
    async function sha256Hex(str) {
        try {
            if (!crypto.subtle) return null;
            const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
            return Array.from(new Uint8Array(buf))
                .map(function (b) { return b.toString(16).padStart(2, "0"); })
                .join("");
        } catch (e) {
            return null;
        }
    }

    async function collectDeviceFingerprint() {
        try {
            const gpu = collectGPUInfo();
            const audio = await collectAudioFingerprint();

            const parts = [
                collectCanvasFingerprint() || "",
                audio,
                collectFontMetrics(),
                gpu ? [gpu.vendor, gpu.renderer, gpu.maxTextureSize, gpu.supportedExtensions].join("|") : "",
                screen.width + "x" + screen.height + "x" + screen.colorDepth,
                window.devicePixelRatio || 1,
                navigator.hardwareConcurrency || "",
                navigator.deviceMemory || "",
                navigator.maxTouchPoints || 0,
                navigator.platform || "",
                (navigator.languages || []).join(","),
                Intl.DateTimeFormat().resolvedOptions().timeZone || "",
                new Date().getTimezoneOffset(),
            ];

            const raw = parts.join("~");
            const hashed = await sha256Hex(raw);
            if (hashed) return hashed;

            // Fallback for non-secure contexts, where SubtleCrypto is unavailable
            let h = 0;
            for (let i = 0; i < raw.length; i++) {
                h = ((h << 5) - h) + raw.charCodeAt(i);
                h = h & h;
            }
            return "w" + (h >>> 0).toString(16);
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       MEDIA CAPABILITIES
       ═══════════════════════════════════════════ */
    function collectMediaCapabilities() {
        try {
            const audio = document.createElement("audio");
            const video = document.createElement("video");
            const caps = {};

            // Audio codecs
            const audioCodecs = ["audio/mpeg", "audio/ogg; codecs=vorbis", "audio/ogg; codecs=opus", "audio/wav", "audio/webm; codecs=opus", "audio/aac", "audio/flac"];
            caps.audio = {};
            audioCodecs.forEach(function (codec) {
                const result = audio.canPlayType(codec);
                if (result) caps.audio[codec] = result;
            });

            // Video codecs
            const videoCodecs = ["video/mp4; codecs=avc1.42E01E", "video/mp4; codecs=hev1", "video/webm; codecs=vp8", "video/webm; codecs=vp9", "video/webm; codecs=av1", "video/ogg; codecs=theora"];
            caps.video = {};
            videoCodecs.forEach(function (codec) {
                const result = video.canPlayType(codec);
                if (result) caps.video[codec] = result;
            });

            return caps;
        } catch (e) {
            return null;
        }
    }

    /* ═══════════════════════════════════════════
       IP ADDRESS FETCHING (IPv4 + IPv6 via HTTPS)
       ═══════════════════════════════════════════ */
    async function fetchIPAddresses() {
        const result = { ipv4: null, ipv6: null };
        try {
            // Fetch IPv4 and IPv6 in parallel
            const [v4Res, v6Res] = await Promise.allSettled([
                fetch("https://api.ipify.org?format=json").then(r => r.json()),
                fetch("https://api64.ipify.org?format=json").then(r => r.json()),
            ]);

            if (v4Res.status === "fulfilled") result.ipv4 = v4Res.value.ip || null;
            if (v6Res.status === "fulfilled") result.ipv6 = v6Res.value.ip || null;

            // api64 returns IPv6 if available, otherwise IPv4
            // If both are the same, the visitor only has IPv4
            if (result.ipv4 && result.ipv6 && result.ipv4 === result.ipv6) {
                result.ipv6 = null;
            }
        } catch (e) {
            // Silent fail
        }
        return result;
    }

    /* ═══════════════════════════════════════════
       GEOLOCATION (ipapi.co — HTTPS)
       ═══════════════════════════════════════════ */
    async function fetchGeoLocation() {
        try {
            // Get IP addresses
            const ips = await fetchIPAddresses();

            // Fetch geolocation using ipapi.co (HTTPS, free 1k/day)
            let location = null;
            try {
                const geoRes = await fetch("https://ipapi.co/json/");
                const data = await geoRes.json();
                if (!data.error) {
                    location = {
                        city: data.city || null,
                        region: data.region || null,
                        country: data.country_name || null,
                        countryCode: data.country_code || null,
                        lat: data.latitude || null,
                        lon: data.longitude || null,
                        timezone: data.timezone || null,
                        isp: data.org || null,
                        org: data.org || null,
                        as: data.asn ? "AS" + data.asn : null,
                        mobile: null,
                        proxy: null,
                        hosting: null,
                    };
                    window.__visitorGeo = {
                        city: data.city,
                        region: data.region,
                        country: data.country_name,
                        countryCode: data.country_code,
                        lat: data.latitude,
                        lon: data.longitude,
                        timezone: data.timezone,
                    };
                }
            } catch (e) {
                // Geolocation failed — still have IPs
            }

            return {
                ipv4: ips.ipv4,
                ipv6: ips.ipv6,
                location: location,
            };
        } catch (e) {
            return { ipv4: null, ipv6: null, location: null };
        }
    }

    /* ═══════════════════════════════════════════
       SCREEN ORIENTATION
       ═══════════════════════════════════════════ */
    function getOrientation() {
        if (screen.orientation) return screen.orientation.type;
        if (window.innerWidth > window.innerHeight) return "landscape";
        return "portrait";
    }

    /* ═══════════════════════════════════════════
       PAGE VISIBILITY TRACKING
       ═══════════════════════════════════════════ */
    let visibleTime = 0;
    let hiddenTime = 0;
    let lastVisibilityChange = Date.now();
    let isVisible = !document.hidden;

    document.addEventListener("visibilitychange", function () {
        const now = Date.now();
        const elapsed = Math.round((now - lastVisibilityChange) / 1000);
        if (isVisible) {
            visibleTime += elapsed;
        } else {
            hiddenTime += elapsed;
        }
        isVisible = !document.hidden;
        lastVisibilityChange = now;
    });

    function getVisibilityStats() {
        // Flush current period
        const now = Date.now();
        const elapsed = Math.round((now - lastVisibilityChange) / 1000);
        const vt = visibleTime + (isVisible ? elapsed : 0);
        const ht = hiddenTime + (isVisible ? 0 : elapsed);
        return { visible: vt, hidden: ht };
    }

    /* ═══════════════════════════════════════════
       SCROLL DEPTH TRACKING
       ═══════════════════════════════════════════ */
    let maxScrollDepth = 0;

    function updateScrollDepth() {
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const docHeight = Math.max(
            document.body.scrollHeight,
            document.documentElement.scrollHeight
        ) - window.innerHeight;
        if (docHeight > 0) {
            const pct = Math.round((scrollTop / docHeight) * 100);
            if (pct > maxScrollDepth) maxScrollDepth = pct;
        }
    }

    window.addEventListener("scroll", updateScrollDepth, { passive: true });

    /* ═══════════════════════════════════════════
       RETURN VISITOR DETECTION
       ═══════════════════════════════════════════ */
    function getReturnVisitorInfo() {
        try {
            const KEY = "__terminal_visits";
            const stored = store.get(KEY);
            let visits = stored ? JSON.parse(stored) : null;
            const now = new Date().toISOString();

            if (!visits) {
                visits = { count: 1, firstVisit: now, lastVisit: now };
            } else if (!isExistingSession) {
                // Only a fresh session is a new visit — a refresh is not
                visits.count += 1;
                visits.lastVisit = now;
            }

            store.set(KEY, JSON.stringify(visits));

            return {
                visitNumber: visits.count,
                isReturn: visits.count > 1,
                firstVisitAt: visits.firstVisit,
            };
        } catch (e) {
            return { visitNumber: 1, isReturn: false, firstVisitAt: null };
        }
    }

    /* ═══════════════════════════════════════════
       SEND TO SUPABASE
       ═══════════════════════════════════════════ */
    async function sendToSupabase(payload, isExisting) {
        try {
            const url = isExisting
                ? SUPABASE_URL + "/rest/v1/rpc/update_visitor_session"
                : SUPABASE_URL + "/rest/v1/visitor_analytics";

            await fetch(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    apikey: SUPABASE_KEY,
                    Authorization: "Bearer " + SUPABASE_KEY,
                    Prefer: "return=minimal",
                },
                body: JSON.stringify(isExisting ? { p_payload: payload } : payload),
            });
        } catch (e) {
            // Silent fail — analytics should never break the site
        }
    }

    const SOCIAL_HOSTS = ["linkedin.com", "instagram.com", "github.com", "x.com", "twitter.com", "medium.com"];
    const SECTION_ID = /^[a-z][a-z0-9-]{0,39}$/;
    const SECTION_DWELL_MS = 1000;

    function linkHost(link) {
        return String(link.hostname || "").toLowerCase().replace(/^www\./, "");
    }

    function classifyClick(link, isResume, isDownload) {
        if (isDownload) return { click_kind: "resume_download" };
        if (isResume) return { click_kind: "resume_open" };
        const host = linkHost(link);
        const slug = link.getAttribute("data-project");
        if (slug) return { project_slug: slug, click_kind: host === "github.com" ? "project_code" : "project_demo" };
        if (link.protocol === "mailto:") return { click_kind: "email" };
        if (host && host !== "github.com" && SOCIAL_HOSTS.indexOf(host) !== -1) return { click_kind: "social" };
        return {};
    }

    let sectionsReady = false;
    const pendingSections = [];

    function flushSectionViews() {
        sectionsReady = true;
        pendingSections.splice(0).forEach(sendSectionView);
    }

    function sendSectionView(section) {
        if (!sectionsReady) {
            pendingSections.push(section);
            return;
        }
        try {
            fetch(SUPABASE_URL + "/rest/v1/rpc/record_section_view", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    apikey: SUPABASE_KEY,
                    Authorization: "Bearer " + SUPABASE_KEY,
                },
                body: JSON.stringify({ p_session_id: sessionId, p_section: section }),
                keepalive: true,
            }).catch(function () { });
        } catch (e) { }
    }

    function startSectionTracking() {
        if (!("IntersectionObserver" in window)) return;
        const targets = Array.prototype.slice
            .call(document.querySelectorAll("main section[id], footer#contact"))
            .filter(function (el) { return SECTION_ID.test(el.id); });
        if (targets.length === 0) return;

        const seen = {};
        const timers = new Map();
        const qualifying = new Set();
        const thresholds = [];
        for (let i = 0; i <= 20; i++) thresholds.push(i / 20);

        function arm(el) {
            if (timers.has(el) || seen[el.id] || document.visibilityState === "hidden") return;
            timers.set(el, setTimeout(function () {
                timers.delete(el);
                if (seen[el.id] || !qualifying.has(el)) return;
                seen[el.id] = true;
                observer.unobserve(el);
                qualifying.delete(el);
                sendSectionView(el.id);
            }, SECTION_DWELL_MS));
        }

        function disarm(el) {
            clearTimeout(timers.get(el));
            timers.delete(el);
        }

        const observer = new IntersectionObserver(function (entries) {
            const viewport = window.innerHeight || document.documentElement.clientHeight || 1;
            entries.forEach(function (entry) {
                const el = entry.target;
                const covers = entry.intersectionRect.height / viewport;
                if (entry.isIntersecting && (entry.intersectionRatio >= 0.4 || covers >= 0.5)) {
                    qualifying.add(el);
                    arm(el);
                } else {
                    qualifying.delete(el);
                    disarm(el);
                }
            });
        }, { threshold: thresholds });

        targets.forEach(function (el) { observer.observe(el); });

        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") {
                timers.forEach(function (_, el) { disarm(el); });
            } else {
                qualifying.forEach(arm);
            }
        });
    }

    /* ═══════════════════════════════════════════
       MAIN COLLECTOR — runs once on page load
       ═══════════════════════════════════════════ */
    async function collectAndSend() {
        startSectionTracking();

        // Wait for page to finish loading
        await new Promise(function (resolve) {
            if (document.readyState === "complete") {
                resolve();
            } else {
                window.addEventListener("load", resolve);
            }
        });

        // Small delay for paint metrics
        await new Promise(function (resolve) { setTimeout(resolve, 1500); });

        // Collect everything in parallel
        const [geo, battery, clientHints, storage, permissions, fingerprint] = await Promise.all([
            fetchGeoLocation(),
            collectBatteryInfo(),
            collectClientHints(),
            collectStorageInfo(),
            collectPermissions(),
            collectDeviceFingerprint(),
        ]);

        // Return visitor info
        const returnInfo = getReturnVisitorInfo();

        const payload = {
            visitor_id: visitorId,
            session_id: sessionId,
            fingerprint: fingerprint,
            ip_address: geo.ipv4,
            ipv6_address: geo.ipv6,
            location: geo.location,
            device: collectDeviceInfo(),
            browser: collectBrowserInfo(),
            connection: collectConnectionInfo(),
            battery: battery,
            performance: collectPerformanceInfo(),
            gpu: collectGPUInfo(),
            client_hints: clientHints,
            storage: storage,
            permissions: permissions,
            canvas_fingerprint: collectCanvasFingerprint(),
            media_capabilities: collectMediaCapabilities(),
            referrer: document.referrer || null,
            page_url: window.location.href,
            source: ANALYTICS_SOURCE,
            uptime: 0,
            visible_time: 0,
            hidden_time: 0,
            scroll_depth: 0,
            visit_number: returnInfo.visitNumber,
            is_return_visitor: returnInfo.isReturn,
            first_visit_at: returnInfo.firstVisitAt,
            screen_orientation: getOrientation(),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
            viewed_resume: false
        };

        if (isExistingSession) {
            // For existing sessions (refreshes), don't reset accumulative metrics
            delete payload.uptime;
            delete payload.visible_time;
            delete payload.hidden_time;
            delete payload.scroll_depth;
        }

        const remainingMs = MIN_VISIT_MS - performance.now();
        if (remainingMs > 0) {
            await new Promise(function (resolve) { setTimeout(resolve, remainingMs); });
        }

        if (!isExistingSession) {
            const openVis = getVisibilityStats();
            payload.uptime = Math.round(performance.now() / 600) / 100;
            payload.visible_time = Math.round(openVis.visible / 0.6) / 100;
            payload.hidden_time = Math.round(openVis.hidden / 0.6) / 100;
            payload.scroll_depth = maxScrollDepth;
        }

        await sendToSupabase(payload, isExistingSession);

        // ─── Heartbeat: update ALL dynamic metrics ───
        const startTime = Date.now() - Math.round(performance.now());

        // ─── Resume Boolean Tracking ───
        let hasViewedResume = false;

        async function getHeartbeatPayload() {
            const uptimeSecs = Math.round((Date.now() - startTime) / 1000);
            const vis = getVisibilityStats();

            // Re-collect dynamic data
            const [battery, storage, permissions] = await Promise.all([
                collectBatteryInfo(),
                collectStorageInfo(),
                collectPermissions(),
            ]);

            return {
                p_session_id: sessionId,
                p_uptime: uptimeSecs,
                p_visible_time: vis.visible,
                p_hidden_time: vis.hidden,
                p_scroll_depth: maxScrollDepth,
                p_battery: battery,
                p_connection: collectConnectionInfo(),
                p_performance: collectPerformanceInfo(),
                p_storage: storage,
                p_permissions: permissions,
                p_screen_orientation: getOrientation(),
                p_viewed_resume: hasViewedResume
            };
        }

        async function sendHeartbeat() {
            try {
                const payload = await getHeartbeatPayload();
                fetch(SUPABASE_URL + "/rest/v1/rpc/update_visitor_heartbeat", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        apikey: SUPABASE_KEY,
                        Authorization: "Bearer " + SUPABASE_KEY,
                    },
                    body: JSON.stringify(payload),
                });
            } catch (e) {
                // Silent fail
            }
        }

        // Flush stats on page close
        function flushOnExit() {
            try {
                const uptimeSecs = Math.round((Date.now() - startTime) / 1000);
                const vis = getVisibilityStats();
                // Synchronous-only data for unload (no await)
                const payload = {
                    p_session_id: sessionId,
                    p_uptime: uptimeSecs,
                    p_visible_time: vis.visible,
                    p_hidden_time: vis.hidden,
                    p_scroll_depth: maxScrollDepth,
                    p_connection: collectConnectionInfo(),
                    p_screen_orientation: getOrientation(),
                    p_viewed_resume: hasViewedResume
                };
                fetch(SUPABASE_URL + "/rest/v1/rpc/update_visitor_heartbeat", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        apikey: SUPABASE_KEY,
                        Authorization: "Bearer " + SUPABASE_KEY,
                    },
                    body: JSON.stringify(payload),
                    keepalive: true,
                });
            } catch (e) {
                // Silent fail
            }
        }

        // First heartbeat after 10 seconds, then every 45 seconds
        setTimeout(function () {
            sendHeartbeat();
            setInterval(sendHeartbeat, 45000);
        }, 10000);

        // Flush on page close
        window.addEventListener("beforeunload", flushOnExit);
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") {
                flushOnExit();
            }
        });

        flushSectionViews();

        // ─── Link Click Tracking ───
        document.addEventListener("click", function (e) {
            const link = e.target.closest("a");
            if (!link || !link.href) return;

            const isResume = link.id === "resume-link" || (link.classList && link.classList.contains("resumeButton"));
            const isDownload = /(download|view) pdf/i.test(link.textContent || "");
            const isSameOrigin = link.origin === window.location.origin;
            const isExternal = (link.href.startsWith("http") && !isSameOrigin) || link.href.startsWith("mailto");

            if (isResume) {
                hasViewedResume = true;
                // Force an immediate heartbeat flush so the database captures this right away
                sendHeartbeat();
            }

            // Only track external links and the resume modal click
            // (ignore internal navigation like #skills, unless it's the resume link)
            const isInternalAnchor = link.href.includes(window.location.host) && link.href.includes("#");

            if ((isExternal && !isInternalAnchor) || isResume || isDownload) {
                let linkText = link.innerText.trim() || link.getAttribute("aria-label") || "";

                if (!linkText) {
                    const icon = link.querySelector("i[class*='ri-']");
                    if (icon) {
                        const match = icon.className.match(/ri-([a-z0-9-]+)-(line|fill)/);
                        if (match) {
                            linkText = match[1];
                            if (linkText === "terminal-box") linkText = "Terminal";
                            if (linkText === "link-m") linkText = "Demo";
                            linkText = linkText.charAt(0).toUpperCase() + linkText.slice(1);
                        }
                    }

                    // Fallback to URL parsing if no icon matches
                    if (!linkText && isExternal) {
                        try {
                            const urlObj = new URL(link.href);
                            let hostname = urlObj.hostname.replace('www.', '');
                            const domainParts = hostname.split('.');
                            if (domainParts.length > 0) {
                                linkText = domainParts[0].charAt(0).toUpperCase() + domainParts[0].slice(1);
                            }
                        } catch (err) { }
                    }
                }

                if (!linkText) linkText = link.href; // Fallback to raw URL
                if (isResume && linkText === link.href) linkText = "RESUME";

                const clickData = {
                    visitor_id: visitorId,
                    session_id: sessionId,
                    page_url: window.location.href,
                    url_clicked: link.href,
                    link_text: linkText
                };
                const kind = classifyClick(link, isResume, isDownload);
                if (kind.click_kind) clickData.click_kind = kind.click_kind;
                if (kind.project_slug) clickData.project_slug = kind.project_slug;

                try {
                    fetch(SUPABASE_URL + "/rest/v1/link_clicks", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            apikey: SUPABASE_KEY,
                            Authorization: "Bearer " + SUPABASE_KEY
                        },
                        body: JSON.stringify(clickData),
                        keepalive: true // Ensure request is sent even if navigating away
                    });
                } catch (err) {
                    // Silent fail
                }
            }
        });
    }

    // Run the collector
    collectAndSend();
})();
