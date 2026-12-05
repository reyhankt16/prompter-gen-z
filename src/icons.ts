const SVG_OPEN =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

export const ICONS = {
  play: `${SVG_OPEN}<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"></polygon></svg>`,
  pause: `${SVG_OPEN}<rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"></rect><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"></rect></svg>`,
  record: `${SVG_OPEN}<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"></circle></svg>`,
  stop: `${SVG_OPEN}<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"></rect></svg>`,
  reset: `${SVG_OPEN}<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><polyline points="3 3 3 8 8 8"></polyline></svg>`,
  sliders: `${SVG_OPEN}<line x1="4" y1="7" x2="20" y2="7"></line><circle cx="9" cy="7" r="2" fill="#14161A"></circle><line x1="4" y1="17" x2="20" y2="17"></line><circle cx="15" cy="17" r="2" fill="#14161A"></circle></svg>`,
  back: `${SVG_OPEN}<polyline points="15 18 9 12 15 6"></polyline></svg>`,
  flip: `${SVG_OPEN}<path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3"></path><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"></path><line x1="12" y1="2" x2="12" y2="22"></line></svg>`,
  download: `${SVG_OPEN}<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`,
  close: `${SVG_OPEN}<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
  alignLeft: `${SVG_OPEN}<line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="15" y2="12"></line><line x1="3" y1="18" x2="18" y2="18"></line></svg>`,
  alignCenter: `${SVG_OPEN}<line x1="3" y1="6" x2="21" y2="6"></line><line x1="6" y1="12" x2="18" y2="12"></line><line x1="4" y1="18" x2="20" y2="18"></line></svg>`,
  copy: `${SVG_OPEN}<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`
} as const;
