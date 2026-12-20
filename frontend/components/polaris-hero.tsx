'use client'

import { useEffect, useRef, useState } from 'react'

const totalStars = 412
const chapterCount = 11
const chapterOf = (index: number) => Math.min(chapterCount, Math.floor(index / (totalStars / chapterCount)) + 1)
const citationStars = [212, 213, 215]

export function PolarisHero() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [announcement, setAnnouncement] = useState('Three example stars are connected to Polaris. Select an orbit star to change the constellation.')

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let width = 0
    let height = 0
    let centerX = 0
    let centerY = 0
    let radius = 0
    let rotation = 0
    let frame = 0
    let lastTime = 0
    let progress = 0
    let pointer: { x: number; y: number } | null = null
    let nearestStar = -1
    let keyboardStar = -1
    const attachedStars = new Set(citationStars)
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const stars = Array.from({ length: totalStars }, (_, index) => {
      const chapter = chapterOf(index)
      return {
        index,
        ring: 0.16 + chapter * 0.07 + (random() - 0.5) * 0.05,
        angle: (index / totalStars) * Math.PI * 6 + (random() - 0.5) * 0.5,
        magnitude: 0.5 + random() * 1.3,
        twinkle: random() * Math.PI * 2,
      }
    })
    const dust = Array.from({ length: 220 }, () => ({ x: random(), y: random(), size: random() * 0.8 + 0.2, phase: random() * Math.PI * 2 }))
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = width * dpr
      canvas.height = height * dpr
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      const wide = width > 900
      centerX = wide ? width * 0.52 : width * 0.5
      centerY = wide ? height * 0.32 : height * 0.68
      radius = Math.min(wide ? width * 0.43 : width * 0.55, height * 0.55)
    }
    const position = (star: (typeof stars)[number]) => {
      const angle = star.angle + rotation
      return [centerX + Math.cos(angle) * star.ring * radius, centerY + Math.sin(angle) * star.ring * radius * 0.78] as const
    }
    const toggleAttachment = (index: number) => {
      if (attachedStars.has(index)) {
        attachedStars.delete(index)
        setAnnouncement(`Star ${index + 1} from chapter ${chapterOf(index)} disconnected from Polaris.`)
      } else {
        attachedStars.add(index)
        setAnnouncement(`Star ${index + 1} from chapter ${chapterOf(index)} connected to Polaris.`)
      }
      nearestStar = index
    }
    const draw = (time: number) => {
      const isLightTheme = document.documentElement.dataset.theme === 'light'
      const foreground = isLightTheme ? '#18252B' : '#EEF0F6'
      const orbitAccent = isLightTheme ? '#246B86' : '#9FD8FF'
      const goldAccent = isLightTheme ? '#8A6620' : '#F2D28B'
      context.clearRect(0, 0, width, height)
      for (const particle of dust) {
        context.globalAlpha = isLightTheme
          ? 0.36 + 0.22 * Math.sin(time / 1400 + particle.phase)
          : 0.18 + 0.2 * Math.sin(time / 1400 + particle.phase)
        context.fillStyle = foreground
        context.fillRect(particle.x * width, particle.y * height, particle.size, particle.size)
      }
      context.globalAlpha = isLightTheme ? 0.58 : 0.22
      context.strokeStyle = orbitAccent
      context.lineWidth = isLightTheme ? 1.8 : 1.2
      for (let chapter = 1; chapter <= chapterCount; chapter += 2) {
        context.beginPath()
        context.ellipse(centerX, centerY, (0.16 + chapter * 0.07) * radius, (0.16 + chapter * 0.07) * radius * 0.78, 0, 0, Math.PI * 2)
        context.stroke()
      }
      const activeCites = Array.from(attachedStars)
      const activeSet = attachedStars
      for (const star of stars) {
        const [x, y] = position(star)
        const isSource = activeSet.has(star.index)
        if (isSource) {
          const pointGlow = context.createRadialGradient(x, y, 0, x, y, 14)
          pointGlow.addColorStop(0, isLightTheme ? 'rgba(36,107,134,.3)' : 'rgba(159,216,255,.32)')
          pointGlow.addColorStop(1, isLightTheme ? 'rgba(36,107,134,0)' : 'rgba(159,216,255,0)')
          context.globalAlpha = 1
          context.fillStyle = pointGlow
          context.beginPath()
          context.arc(x, y, 14, 0, Math.PI * 2)
          context.fill()
        }
        context.globalAlpha = isSource
          ? 1
          : isLightTheme
            ? 0.45 + 0.25 * Math.sin(time / 900 + star.twinkle)
            : 0.32 + 0.23 * Math.sin(time / 900 + star.twinkle)
        context.fillStyle = isSource ? orbitAccent : foreground
        context.beginPath()
        context.arc(x, y, isSource ? 2.8 : star.magnitude * 0.85, 0, Math.PI * 2)
        context.fill()
        if (star.index === nearestStar) {
          context.globalAlpha = 1
          context.strokeStyle = goldAccent
          context.beginPath()
          context.arc(x, y, 8, 0, Math.PI * 2)
          context.stroke()
        }
      }
      const glow = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, 27)
      glow.addColorStop(0, isLightTheme ? 'rgba(138,102,32,.35)' : 'rgba(242,210,139,.85)')
      glow.addColorStop(1, isLightTheme ? 'rgba(138,102,32,0)' : 'rgba(242,210,139,0)')
      context.globalAlpha = 1
      context.fillStyle = glow
      context.beginPath()
      context.arc(centerX, centerY, 27, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = goldAccent
      context.beginPath()
      context.arc(centerX, centerY, 3.5, 0, Math.PI * 2)
      context.fill()
      const segments = activeCites.length
      const drawnSegments = progress * segments
      context.strokeStyle = orbitAccent
      context.lineWidth = isLightTheme ? 1.8 : 1
      context.setLineDash([3, 4])
      for (let index = 0; index < segments; index++) {
        const fraction = Math.min(1, Math.max(0, drawnSegments - index))
        if (!fraction) break
        const [x, y] = position(stars[activeCites[index]])
        context.globalAlpha = isLightTheme ? 1 : 0.8
        context.beginPath()
        context.moveTo(centerX, centerY)
        context.lineTo(centerX + (x - centerX) * fraction, centerY + (y - centerY) * fraction)
        context.stroke()
      }
      context.setLineDash([])
      activeCites.forEach((index, sourceIndex) => {
        if (drawnSegments < sourceIndex + 1) return
        const [x, y] = position(stars[index])
        context.globalAlpha = 1
        context.strokeStyle = orbitAccent
        context.lineWidth = isLightTheme ? 1.8 : 1
        context.beginPath()
        context.arc(x, y, 9, 0, Math.PI * 2)
        context.stroke()
      })
      if (pointer) {
        let closest = -1
        let closestDistance = 100
        stars.forEach((star) => {
          const [x, y] = position(star)
          const distance = (x - pointer!.x) ** 2 + (y - pointer!.y) ** 2
          if (distance < closestDistance) { closestDistance = distance; closest = star.index }
        })
        nearestStar = closest
      } else nearestStar = keyboardStar
      context.globalAlpha = 1
    }
    const animate = (time: number) => {
      if (!reducedMotion) rotation += 0.00004 * (time - lastTime || 16)
      lastTime = time
      if (progress < 1) progress = Math.min(1, progress + 0.012)
      draw(time)
      frame = window.requestAnimationFrame(animate)
    }
    resize()
    frame = window.requestAnimationFrame(animate)
    window.addEventListener('resize', resize)
    const movePointer = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect()
      pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      keyboardStar = -1
    }
    const leaveCanvas = () => { pointer = null }
    const focusCanvas = () => {
      if (keyboardStar >= 0) return
      keyboardStar = 0
      nearestStar = 0
      setAnnouncement(`Star 1 from chapter ${chapterOf(0)} selected. Press Enter to connect or disconnect it from Polaris.`)
    }
    const clickStar = (event: MouseEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top
      let closest = -1
      let closestDistance = 22 * 22
      for (const star of stars) {
        const [starX, starY] = position(star)
        const distance = (starX - x) ** 2 + (starY - y) ** 2
        if (distance < closestDistance) {
          closestDistance = distance
          closest = star.index
        }
      }
      if (closest < 0) return
      pointer = { x, y }
      keyboardStar = closest
      toggleAttachment(closest)
    }
    const controlWithKeyboard = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
      if (step) {
        event.preventDefault()
        keyboardStar = (keyboardStar + step + totalStars) % totalStars
        nearestStar = keyboardStar
        pointer = null
        setAnnouncement(`Star ${keyboardStar + 1} from chapter ${chapterOf(keyboardStar)} selected. Press Enter to connect or disconnect it from Polaris.`)
      } else if ((event.key === 'Enter' || event.key === ' ') && keyboardStar >= 0) {
        event.preventDefault()
        toggleAttachment(keyboardStar)
      }
    }
    canvas.addEventListener('pointermove', movePointer)
    canvas.addEventListener('pointerleave', leaveCanvas)
    canvas.addEventListener('focus', focusCanvas)
    canvas.addEventListener('click', clickStar)
    canvas.addEventListener('keydown', controlWithKeyboard)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('pointermove', movePointer)
      canvas.removeEventListener('pointerleave', leaveCanvas)
      canvas.removeEventListener('focus', focusCanvas)
      canvas.removeEventListener('click', clickStar)
      canvas.removeEventListener('keydown', controlWithKeyboard)
    }
  }, [])

  return (
    <header className="hero orbit-hero">
      <canvas
        ref={canvasRef}
        className="star-canvas"
        role="application"
        tabIndex={0}
        aria-label="Polaris interactive star orbit"
        aria-describedby="orbit-instructions"
      />
      <div className="hero-grain" aria-hidden="true" />
      <div className="hero-inner">
        <div className="hero-copy">
          <h1 className="orbit-title">Every answer has a <em>fixed point.</em></h1>
          <p className="hero-description">A study space that connects every answer to the passages behind it.</p>
          <p className="orbit-hint"><span className="orbit-hint-star" aria-hidden="true" />Click an orbit star to connect it to Polaris</p>
        </div>
      </div>
      <p className="sr-only" id="orbit-instructions">Use the arrow keys to select an orbit star, then press Enter or Space to connect or disconnect it from Polaris. You can also click a star.</p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    </header>
  )
}
