const tau = Math.PI * 2;
export function polygon({ points }) {
  const shape = new Path2D();
  if (points?.length >= 6) {
    shape.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2)
      shape.lineTo(points[i], points[i + 1]);
    shape.closePath();
  }
  return shape;
}

// There is no canvas geometry for an unpublished map or an unviewed floor.
// Trace both sides of each corner so even a narrow doorway casts a shadow.
export function trace({ x, y, rotation = 0 }, range, angle = 360, edges = []) {
  const start = ((rotation + 90 - angle / 2) * Math.PI) / 180,
    span = (angle * Math.PI) / 180;
  const rays = [];
  for (let i = 0; i <= 144; i++) rays.push((span * i) / 144);
  for (const { c } of edges)
    for (const j of [0, 2]) {
      const a =
        (((Math.atan2(c[j + 1] - y, c[j] - x) - start) % tau) + tau) % tau;
      for (const d of [a - 0.00001, a, a + 0.00001])
        if (d >= 0 && d <= span) rays.push(d);
    }
  const points = angle < 360 ? [x, y] : [];
  for (const ray of rays.sort((a, b) => a - b)) {
    const dx = Math.cos(start + ray),
      dy = Math.sin(start + ray);
    let far = range,
      limited = Infinity;
    for (const {
      c: [a, b, u, v],
      half,
    } of edges) {
      const vx = u - a,
        vy = v - b,
        det = dx * vy - dy * vx;
      if (Math.abs(det) < 1e-8) continue;
      const t = ((a - x) * vy - (b - y) * vx) / det,
        k = ((a - x) * dy - (b - y) * dx) / det;
      if (t < 0.0001 || t > far || k < 0 || k > 1) continue;
      if (half) {
        if (Math.abs(t - limited) < 0.0001) continue;
        far = Math.min(far, Math.max(t, limited));
        limited = Math.min(t, limited);
      } else far = t;
    }
    points.push(x + dx * far, y + dy * far);
  }
  return polygon({ points });
}
