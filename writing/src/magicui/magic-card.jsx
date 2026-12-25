// Magic UI · https://magicui.design/r/magic-card.json (MIT)
// Gradient mode, with local palette and no utility-CSS dependency.
import React from 'react'
import { motion, useMotionTemplate, useMotionValue } from 'motion/react'
export function MagicCard({ children, className, reduced }) {
  const mouseX = useMotionValue(-300)
  const mouseY = useMotionValue(-300)
  const borderBackground = useMotionTemplate`radial-gradient(205px circle at ${mouseX}px ${mouseY}px, var(--desk-coral), var(--admin-line) 100%)`
  const gradientBackground = useMotionTemplate`radial-gradient(240px circle at ${mouseX}px ${mouseY}px, var(--desk-coral), transparent 100%)`
  function move(event) {
    if (reduced || event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    mouseX.set(event.clientX - rect.left)
    mouseY.set(event.clientY - rect.top)
  }
  return (
    <motion.div
      className={'magic-card ' + className}
      onPointerMove={move}
      onPointerLeave={() => {
        mouseX.set(-300)
        mouseY.set(-300)
      }}
      style={{ background: reduced ? 'var(--admin-line)' : borderBackground }}
    >
      {!reduced && (
        <motion.div aria-hidden className="magic-fill" style={{ background: gradientBackground }} />
      )}
      <div className="magic-content">{children}</div>
    </motion.div>
  )
}
