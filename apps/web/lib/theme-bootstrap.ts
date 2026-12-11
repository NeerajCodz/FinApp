export const THEME_COLORS = {
  dark: '#000000',
  light: '#FFFFFF',
} as const;

/**
 * Synchronous pre-paint bootstrap script injected into `<head>` in `apps/web/app/layout.tsx`.
 * Locks `/` to dark mode and resolves saved or system appearance on all other routes before
 * first paint so light mode renders `#FFFFFF` without an initial dark flash or overscroll band.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var r=document.documentElement;var isLanding=window.location.pathname==='/';var appearance='dark';var theme='dark';if(!isLanding){try{var saved=window.localStorage.getItem('finapp.appearance.mode.v1');if(saved==='light'||saved==='dark'||saved==='system'){appearance=saved;}}catch(e){}if(appearance==='system'){try{theme=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}catch(e){theme='dark';}}else{theme=appearance;}}r.setAttribute('data-theme',theme);r.setAttribute('data-appearance',isLanding?'dark':appearance);r.style.colorScheme=theme;var color=theme==='dark'?'${THEME_COLORS.dark}':'${THEME_COLORS.light}';var metas=document.querySelectorAll('meta[name="theme-color"]');if(metas.length>0){for(var i=0;i<metas.length;i++){metas[i].setAttribute('content',color);}}else if(document.head){var m=document.createElement('meta');m.name='theme-color';m.content=color;document.head.appendChild(m);}}catch(e){}})();`;
