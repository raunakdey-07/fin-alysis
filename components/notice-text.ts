/** Set the first time the site is opened in a browser. */
export const NOTICE_KEY = "finalysis_notice_shown";
export const NOTICE_ATTRIBUTE = "data-notice-hidden";

/**
 * Shows the notice on the first visit only.
 *
 * It runs before the page is drawn. On the first visit it notes that the notice
 * has been shown, and on every later one it hides it. The notice itself is part
 * of the page the server sends, so a new reader sees it with the first paint,
 * even when no script arrives, and nothing moves when React starts.
 *
 * A browser may load a page ahead of time and never show it. That is not a
 * visit, so it is noted only once the page is on screen.
 */
export const NOTICE_SCRIPT = `try{if(localStorage.getItem("${NOTICE_KEY}"))document.documentElement.setAttribute("${NOTICE_ATTRIBUTE}","");else{let n=()=>localStorage.setItem("${NOTICE_KEY}","1");document.prerendering?document.addEventListener("prerenderingchange",n,{once:true}):n()}}catch(_){}`;

/** Who is behind the numbers, in the words the footer repeats on every page. */
export const NOT_REGISTERED =
  "Fin-alysis is an educational project. It is not registered with SEBI as an investment adviser or research analyst.";
export const NOT_ADVICE = "Nothing here is advice, or a recommendation to buy, sell or hold.";
