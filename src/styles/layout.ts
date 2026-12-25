export const layoutStyles = `
  *, *::before, *::after { box-sizing: border-box }
  body {
    margin: 0;
    font: 16px/1.5 var(--font-family);
    color: #f5f7ff;
    background: radial-gradient(ellipse 920px 540px at 15% 0, #192445, transparent),
                radial-gradient(ellipse 640px 520px at 95% 12%, #221c38, transparent),
                var(--color-background);
    background-repeat: no-repeat;
    min-height: 100svh;
    overflow-wrap: anywhere;
    accent-color: var(--color-primary);
  }
  a { color: #a8c9ff }
  h1,h2,h3,p { margin: 0 0 12px }
  h1,h2,h3 { line-height: 1.16; letter-spacing: -.035em }
  h1 { font-size: clamp(28px,4vw,38px) }
  h2 { font-size: 21px }
  p, small { color: var(--color-text-secondary) }
  .container {
    max-width: 1080px;
    margin: auto;
    padding: clamp(16px,4vw,36px) max(14px,env(safe-area-inset-left),env(safe-area-inset-right)) calc(36px + env(safe-area-inset-bottom));
  }
  .container-wide { max-width: 1440px }
  .container:has(form[action$="/edit"]) { max-width: 740px }
  .header-with-actions,.header-actions,.brand,.dialog-head,.library-head {
    display:flex; align-items:center; flex-wrap:wrap; gap:10px;
  }
  .header-with-actions,.dialog-head,.library-head { justify-content:space-between; margin-bottom:20px }
  .header-title { min-width:0; flex:1 1 280px }
  .header-title h1,.dialog-head h2,.library-head h1 { margin:0 }
  .brand { font-size:17px; font-weight:650; letter-spacing:-.035em; margin-bottom:0; color:white }
  .mark {
    display:grid; place-items:center; width:36px; height:36px; border-radius:11px;
    background:linear-gradient(150deg,#ffbd61,#ff672b 85%);
    box-shadow:inset 0 1px 2px #fff9,0 4px 16px #ff721727;
  }
  .auth-container { min-height:100svh; display:grid; place-items:center }
  .auth-card { width:100% }
  .auth-card .brand { margin:0 0 28px }
  .auth-card h1 { font-size:28px }
  .auth-card summary { color:#accaff; min-height:44px; padding-block:10px }
  .library-head { margin-top:32px }
  .library-head .pill { vertical-align:middle; letter-spacing:0 }
  @media(max-width:650px){
    .header-with-actions { align-items:stretch; flex-direction:column; gap:14px }
    .header-title { flex:auto }
    .header-actions { gap:6px }
    .header-actions .button { font-size:13px; padding-inline:11px }
    .library-head { margin:20px 0 14px }
  }
`;
