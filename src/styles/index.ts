import { html } from "hono/html";
// Main style exports file
// Combines all style components and re-exports them for easy imports

import { variables } from './variables';
import { layoutStyles } from './layout';
import { componentStyles } from './components';
import { utilityStyles } from './utilities';

// Combine all style components into a single CSS string
export const designSystem = `
  ${variables}
  ${layoutStyles}
  ${componentStyles}
  ${utilityStyles}
`;

// Re-export everything for modular usage if needed
export { variables, layoutStyles, componentStyles, utilityStyles };


export const brand = html`<div class="brand">
  <span class="mark">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
      <circle cx="5" cy="19" r="1.3" fill="currentColor"/>
      <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/>
    </svg>
  </span>Email to RSS
</div>`;
