// Dependency-free so the config loader and the pre-hydration scripts share the same constants.
export const cspHeader = "Content-Security-Policy";
export const cspReportOnlyHeader = "Content-Security-Policy-Report-Only";

export const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
];

// The browser and the CSP generator use the same pre-hydration script text.
export const THEME_STORAGE_KEY = "nifi-theme"

// react-style-singleton reads this nonce when Radix injects scroll-lock CSS.
export const THEME_INIT_SCRIPT = `(function(){var s=document.currentScript;if(s&&s.nonce)window.__webpack_nonce__=s.nonce;try{var k=${JSON.stringify(
  THEME_STORAGE_KEY
)};var v=localStorage.getItem(k);var valid=v==="light"||v==="dark"||v==="sepia"||v==="system";var pref=valid?v:"system";var darkMq=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var resolved=pref==="system"?(darkMq?"dark":"light"):pref;var root=document.documentElement;root.setAttribute("data-theme",resolved);root.classList.toggle("dark",resolved==="dark");}catch(e){}})();`

export const READER_SETTINGS_STORAGE_KEY = "nifinovel:reader-settings:v1"

export const READER_INIT_SCRIPT =
  `(function(){try{var c=document.currentScript;var r=c&&c.parentElement;if(!r||!r.hasAttribute("data-reader-root"))return;var raw=window.localStorage.getItem(${JSON.stringify(READER_SETTINGS_STORAGE_KEY)});if(!raw)return;var p=JSON.parse(raw);var s=p&&p.state&&p.state.settings&&typeof p.state.settings==="object"?p.state.settings:p;if(!s||typeof s!=="object")return;var th=["system","light","sepia","soft-blue","dark","oled","custom"];var ff=["serif","sans-serif","accessible","system"];var cw=["narrow","medium","wide","full"];var ta=["left","justify"];var dl=["translation","original","bilingual"];var hx=/^#[0-9a-f]{6}$/i;if(typeof s.theme==="string"&&th.indexOf(s.theme)!==-1){r.setAttribute("data-reader-theme",s.theme);if(s.theme==="custom"&&typeof s.backgroundColor==="string"&&hx.test(s.backgroundColor)&&typeof s.textColor==="string"&&hx.test(s.textColor)){r.style.setProperty("--reader-bg",s.backgroundColor);r.style.setProperty("--reader-fg",s.textColor);}else{r.style.removeProperty("--reader-bg");r.style.removeProperty("--reader-fg");}}if(typeof s.fontFamily==="string"&&ff.indexOf(s.fontFamily)!==-1){r.setAttribute("data-reader-font",s.fontFamily);}if(typeof s.fontSize==="number"&&isFinite(s.fontSize)){var fs=Math.min(32,Math.max(14,Math.round(s.fontSize)));r.style.setProperty("--reader-font-size",(fs/16)+"rem");}if(typeof s.lineHeight==="number"&&isFinite(s.lineHeight)){var lh=Math.min(2.2,Math.max(1.4,Math.round(s.lineHeight*10)/10));r.style.setProperty("--reader-line-height",String(lh));}if(typeof s.paragraphSpacing==="number"&&isFinite(s.paragraphSpacing)){var ps=Math.min(2,Math.max(0.5,Math.round(s.paragraphSpacing*10)/10));r.style.setProperty("--reader-p-spacing",ps+"em");}if(typeof s.contentWidth==="string"&&cw.indexOf(s.contentWidth)!==-1){r.setAttribute("data-content-width",s.contentWidth);}if(typeof s.textAlign==="string"&&ta.indexOf(s.textAlign)!==-1){r.setAttribute("data-text-align",s.textAlign);}if(typeof s.indentFirstLine==="boolean"){r.setAttribute("data-indent",s.indentFirstLine?"true":"false");}if(r.getAttribute("data-source-lang")!=="vi"&&r.getAttribute("data-has-translation")==="true"&&typeof s.displayLanguage==="string"&&dl.indexOf(s.displayLanguage)!==-1){r.setAttribute("data-display-lang",s.displayLanguage);}}catch(e){}})();`
