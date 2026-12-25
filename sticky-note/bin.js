window.stickyBinIcon = `<svg viewBox="0 0 106 112" aria-hidden="true">
        <defs>
          <linearGradient id="steel">
            <stop stop-color="#6a6864"/><stop offset=".07" stop-color="#cdcac4"/>
            <stop offset=".19" stop-color="#868582"/><stop offset=".35" stop-color="#eeede9"/>
            <stop offset=".68" stop-color="#a8a6a1"/><stop offset=".92" stop-color="#75736f"/><stop offset="1" stop-color="#bbb9b5"/>
          </linearGradient>
          <linearGradient id="inside" x2="0" y2="1">
            <stop stop-color="#787773"/><stop offset="1" stop-color="#e5e4df"/>
          </linearGradient>
          <pattern id="wire" width="6" height="8" patternUnits="userSpaceOnUse">
            <path d="M0 0 6 8M6 0 0 8" stroke="#666660" stroke-width=".95"/>
            <path d="M0 1 6 9M6 1 0 9" stroke="white" stroke-width=".6"/>
          </pattern>
          <path id="bowl" d="M11 19Q53 39 95 19L84 96C79 108 27 108 22 96Z"/>
        </defs>
        <ellipse cx="53" cy="95" rx="31" ry="8.5" fill="url(#inside)" stroke="#77746d"/>
        <ellipse cx="53" cy="20" rx="41" ry="11" fill="url(#inside)"/>
        <path d="M11 20Q53 0 95 20L84 95Q53 76 22 95Z" fill="url(#wire)" opacity=".43"/>
        <g id="scrap" stroke="#a19772" stroke-width=".6">
          <path fill="var(--scrap)" d="M18 40 16 18 27 9 33 12 45 3 58 8 68 6 83 17 85 34 56 61Z"/>
          <path fill="#493713" opacity=".25" d="M16 18 40 25 27 9 51 20 58 8 63 26 83 17 62 38 34 29Z"/>
          <path fill="#fff" opacity=".6" d="M45 3 51 20 58 8M68 6 63 26 83 17"/>
        </g>
        <use href="#bowl" fill="url(#steel)" opacity=".39"/>
        <use href="#bowl" fill="url(#wire)" stroke="#696762" stroke-width="1.4"/>
        <path d="M22 94C27 105 79 105 84 94" stroke="url(#steel)" fill="none" stroke-width="4"/>
        <g id="rim" fill="none">
          <ellipse cx="53" cy="20" rx="42.5" ry="11.2" stroke="#6f6c67" stroke-width="5"/>
          <ellipse cx="53" cy="19.7" rx="42.5" ry="10.8" stroke="url(#steel)" stroke-width="3.8"/>
          <ellipse cx="53" cy="18.8" rx="42.5" ry="11" stroke="#fff" stroke-width=".8"/>
        </g>
      </svg>`;
