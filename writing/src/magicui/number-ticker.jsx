// Magic UI · https://magicui.design/r/number-ticker.json (MIT)
// Integer variation. An interrupted spring retains its position and velocity.
import React, { useEffect, useRef } from 'react'
import { useInView, useMotionValue, useSpring } from 'motion/react'
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })
export function NumberTicker({ value, reduced }) {
  const ref = useRef(null)
  const motionValue = useMotionValue(0)
  const springValue = useSpring(motionValue, { damping: 36, stiffness: 315 })
  const isInView = useInView(ref, { once: true })
  useEffect(
    () =>
      springValue.on('change', (latest) => {
        if (ref.current) ref.current.textContent = format.format(latest)
      }),
    [springValue],
  )
  useEffect(() => {
    if (reduced || !isInView) {
      motionValue.jump(value)
      springValue.jump(value)
      ref.current.textContent = format.format(value)
    } else motionValue.set(value)
  }, [value, isInView, reduced, motionValue, springValue])
  return <span aria-label={format.format(value)} ref={ref} />
}
