const MIN_VISIBLE_DIAGRAM_PIXELS = 64;

export function constrainDiagramPan(transform, viewport) {
  const svg = viewport?.querySelector('svg');
  if (!svg || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) return transform;

  const { width: viewBoxWidth, height: viewBoxHeight } = svg.viewBox.baseVal;
  const { x, y, scale } = transform;
  if (
    viewBoxWidth <= 0 ||
    viewBoxHeight <= 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(scale) ||
    scale <= 0
  ) {
    return transform;
  }

  const fitScale = Math.min(viewport.clientWidth / viewBoxWidth, viewport.clientHeight / viewBoxHeight);
  if (!Number.isFinite(fitScale) || fitScale <= 0) return transform;

  const svgScale = Math.max(1, scale);
  const contentWidth = viewBoxWidth * fitScale * scale;
  const contentHeight = viewBoxHeight * fitScale * scale;
  // Account for viewBox letterboxing and scroll position before bounding the pan.
  const baseOffsetX = ((viewport.clientWidth - viewBoxWidth * fitScale) / 2) * svgScale - viewport.scrollLeft;
  const baseOffsetY = ((viewport.clientHeight - viewBoxHeight * fitScale) / 2) * svgScale - viewport.scrollTop;
  const contentLeft = baseOffsetX + x * fitScale;
  const contentTop = baseOffsetY + y * fitScale;
  const visibleWidth = Math.min(MIN_VISIBLE_DIAGRAM_PIXELS, contentWidth);
  const visibleHeight = Math.min(MIN_VISIBLE_DIAGRAM_PIXELS, contentHeight);
  const boundedLeft = Math.min(
    viewport.clientWidth - visibleWidth,
    Math.max(visibleWidth - contentWidth, contentLeft),
  );
  const boundedTop = Math.min(
    viewport.clientHeight - visibleHeight,
    Math.max(visibleHeight - contentHeight, contentTop),
  );

  return {
    ...transform,
    x: x + (boundedLeft - contentLeft) / fitScale,
    y: y + (boundedTop - contentTop) / fitScale,
  };
}
