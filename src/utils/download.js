export function getSvgString(svgEl) {
  const clone = svgEl.cloneNode(true)
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return new XMLSerializer().serializeToString(clone)
}

export function downloadSvg(svgEl, filename = 'monitor.svg') {
  const blob = new Blob([getSvgString(svgEl)], {
    type: 'image/svg+xml;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function downloadPng(svgEl, filename = 'monitor.png', width = 800, height = 1200, scale = 2) {
  const viewBox = svgEl.viewBox?.baseVal
  width = viewBox?.width > 0 ? viewBox.width : width
  height = viewBox?.height > 0 ? viewBox.height : height
  const fail = () => alert('PNG 导出失败，请改用 SVG。')
  if (![width, height, scale].every(value => Number.isFinite(value) && value > 0)) {
    fail()
    return
  }
  const clone = svgEl.cloneNode(true)
  clone.setAttribute('width', width)
  clone.setAttribute('height', height)
  const blob = new Blob([getSvgString(clone)], {
    type: 'image/svg+xml;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.onload = function () {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width * scale
      canvas.height = height * scale
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas 2D context unavailable')
      ctx.scale(scale, scale)
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) {
          fail()
          return
        }
        let pngUrl
        let a
        try {
          pngUrl = URL.createObjectURL(pngBlob)
          a = document.createElement('a')
          a.href = pngUrl
          a.download = filename
          document.body.appendChild(a)
          a.click()
        } catch {
          fail()
        } finally {
          a?.remove()
          if (pngUrl) URL.revokeObjectURL(pngUrl)
        }
      }, 'image/png')
    } catch {
      fail()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  img.onerror = () => {
    URL.revokeObjectURL(url)
    alert('PNG 导出失败，请改用 SVG。')
  }
  img.src = url
}