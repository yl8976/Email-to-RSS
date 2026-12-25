// Interactive scripts for UI elements
// Handles modals, toggles, and other UI interactions

export const modalScripts = `
  // Modal Functionality
  function setupModals() {
    const modalTriggers = document.querySelectorAll('[data-modal-target]');
    
    modalTriggers.forEach(trigger => {
      trigger.addEventListener('click', (e) => {
        e.preventDefault();
        const modalId = trigger.getAttribute('data-modal-target');
        const modal = document.getElementById(modalId);
        
        if (modal) {
          modal.classList.add('visible');
        }
      });
    });
    
    // Close modals when clicking outside or on close button
    document.addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-bg') || e.target.classList.contains('modal-close')) {
        const modal = e.target.closest('.modal-bg');
        if (modal) {
          modal.classList.remove('visible');
        }
      }
    });
    
    // Close modals with ESC key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const visibleModals = document.querySelectorAll('.modal-bg.visible');
        visibleModals.forEach(modal => {
          modal.classList.remove('visible');
        });
      }
    });
  }
`;

export const emailViewScripts = `
  function setupEmailViews() {
    const views = ['rendered', 'raw'];
    for (const name of views) {
      document.getElementById(name + '-button')?.addEventListener('click', () => {
        for (const view of views) {
          const active = view === name;
          const button = document.getElementById(view + '-button');
          document.getElementById(view + '-view').hidden = !active;
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', String(active));
        }
      });
    }
  }
`;

export const initScripts = `
  // Initialize all interactive elements
  function initInteractive() {
    setupModals();
    setupCopyableElements();
    setupEmailViews();
    setupFeedEditor();
  }
  
  // Run setup when DOM is fully loaded
  document.addEventListener('DOMContentLoaded', initInteractive);
`; 