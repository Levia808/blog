import React from 'react'
export function Icon({ glyph }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyph.map(([tag, attrs], i) => React.createElement(tag, { ...attrs, key: i }))}
    </svg>
  )
}
export function Button({ name, glyph, children, ...props }) {
  return (
    <button type="button" title={name} aria-label={name} {...props}>
      <Icon glyph={glyph} />
      {children}
    </button>
  )
}
