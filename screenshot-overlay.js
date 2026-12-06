// Full-canvas gradient drawn after the screenshot/device and before foreground content.
// Kept separate from background-image overlays and text gradients.
var screenshotOverlayPresets = [
    { id: 'black-bottom', label: 'Fade to Black (Bottom)', gradient: { angle: 90, stops: [
        { color: '#000000', position: 0, alpha: 0 }, { color: '#000000', position: 100, alpha: 100 }
    ] } },
    { id: 'black-top', label: 'Fade to Black (Top)', gradient: { angle: 90, stops: [
        { color: '#000000', position: 0, alpha: 100 }, { color: '#000000', position: 100, alpha: 0 }
    ] } },
    { id: 'white-bottom', label: 'Fade to White (Bottom)', gradient: { angle: 90, stops: [
        { color: '#ffffff', position: 0, alpha: 0 }, { color: '#ffffff', position: 100, alpha: 100 }
    ] } },
    { id: 'white-top', label: 'Fade to White (Top)', gradient: { angle: 90, stops: [
        { color: '#ffffff', position: 0, alpha: 100 }, { color: '#ffffff', position: 100, alpha: 0 }
    ] } },
    { id: 'vignette', label: 'Top & Bottom Vignette', gradient: { angle: 90, stops: [
        { color: '#000000', position: 0, alpha: 80 }, { color: '#000000', position: 50, alpha: 0 },
        { color: '#000000', position: 100, alpha: 80 }
    ] } },
    { id: 'indigo', label: 'Indigo Tint', gradient: { angle: 135, stops: [
        { color: '#667eea', position: 0, alpha: 30 }, { color: '#764ba2', position: 100, alpha: 70 }
    ] } }
];

function createDefaultScreenshotOverlay() {
    return {
        enabled: false,
        opacity: 100,
        gradient: JSON.parse(JSON.stringify(screenshotOverlayPresets[0].gradient))
    };
}

// Old projects have no overlay; leave it off rather than changing their appearance.
function normalizeScreenshotOverlay(overlay) {
    if (!overlay || typeof overlay !== 'object' || Array.isArray(overlay)) {
        return createDefaultScreenshotOverlay();
    }
    overlay.enabled = overlay.enabled === true;
    overlay.opacity = Number.isFinite(overlay.opacity) ? Math.max(0, Math.min(100, overlay.opacity)) : 100;
    if (!overlay.gradient || typeof overlay.gradient !== 'object' || Array.isArray(overlay.gradient)) {
        overlay.gradient = createDefaultScreenshotOverlay().gradient;
    }
    const gradient = overlay.gradient;
    gradient.angle = Number.isFinite(gradient.angle) ? Math.max(0, Math.min(360, gradient.angle)) : 90;
    if (!Array.isArray(gradient.stops) || gradient.stops.length < 2) {
        gradient.stops = createDefaultScreenshotOverlay().gradient.stops;
    }
    gradient.stops = gradient.stops.map(stop => {
        if (!stop || typeof stop !== 'object') stop = {};
        let color = /^#([a-f\d]{3}|[a-f\d]{6})$/i.test(stop.color) ? stop.color : '#000000';
        if (color.length === 4) color = '#' + color.slice(1).split('').map(channel => channel + channel).join('');
        return {
            color,
            position: Number.isFinite(stop.position) ? Math.max(0, Math.min(100, stop.position)) : 0,
            alpha: Number.isFinite(stop.alpha) ? Math.max(0, Math.min(100, stop.alpha)) : 100
        };
    });
    return overlay;
}

function getScreenshotOverlayPresetId(overlay) {
    const gradient = overlay.gradient;
    const preset = screenshotOverlayPresets.find(preset =>
        preset.gradient.angle === gradient.angle && preset.gradient.stops.length === gradient.stops.length &&
        preset.gradient.stops.every((stop, index) => {
            const current = gradient.stops[index];
            return stop.color.toLowerCase() === current.color.toLowerCase() &&
                stop.position === current.position && stop.alpha === current.alpha;
        })
    );
    return preset?.id || 'custom';
}

function addScreenshotOverlayStop(overlay) {
    const sorted = overlay.gradient.stops.slice().sort((left, right) => left.position - right.position);
    let left = sorted[0];
    let right = sorted[1];
    for (let index = 1; index < sorted.length - 1; index++) {
        if (sorted[index + 1].position - sorted[index].position > right.position - left.position) {
            left = sorted[index];
            right = sorted[index + 1];
        }
    }
    // Append in UI order so the original two anchors stay in place and the new stop can be removed.
    overlay.gradient.stops.push({ color: right.color, position: (left.position + right.position) / 2,
        alpha: (left.alpha + right.alpha) / 2 });
}

function getScreenshotOverlayGradientLine(dims, angleDegrees) {
    const angle = angleDegrees * Math.PI / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    // Project the canvas onto the gradient direction. The outermost corners then
    // reach exactly 0% and 100%, even for diagonal gradients and landscape exports.
    const halfLength = (Math.abs(dx) * dims.width + Math.abs(dy) * dims.height) / 2;
    return [
        dims.width / 2 - dx * halfLength, dims.height / 2 - dy * halfLength,
        dims.width / 2 + dx * halfLength, dims.height / 2 + dy * halfLength
    ];
}

function drawScreenshotOverlayToContext(context, dims, settings) {
    const overlay = normalizeScreenshotOverlay(settings);
    if (!overlay.enabled || overlay.opacity === 0 || !Number.isFinite(dims.width) ||
        !Number.isFinite(dims.height) || dims.width <= 0 || dims.height <= 0) return;

    context.save();
    try {
        const gradient = context.createLinearGradient(...getScreenshotOverlayGradientLine(dims, overlay.gradient.angle));
        overlay.gradient.stops.forEach(stop => {
            const hex = stop.color.slice(1);
            const red = parseInt(hex.slice(0, 2), 16);
            const green = parseInt(hex.slice(2, 4), 16);
            const blue = parseInt(hex.slice(4, 6), 16);
            gradient.addColorStop(stop.position / 100, `rgba(${red}, ${green}, ${blue}, ${stop.alpha / 100})`);
        });
        context.globalAlpha *= overlay.opacity / 100;
        context.globalCompositeOperation = 'source-over';
        context.fillStyle = gradient;
        context.fillRect(0, 0, dims.width, dims.height);
    } finally {
        context.restore();
    }
}
