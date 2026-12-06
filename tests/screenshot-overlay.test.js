const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const overlays = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'screenshot-overlay.js'), 'utf8'), overlays);

function recordingContext() {
    const saved = [];
    const calls = [];
    const context = { globalAlpha: 0.6, globalCompositeOperation: 'multiply', fillStyle: '#ff0000', calls };
    context.save = () => saved.push({ globalAlpha: context.globalAlpha, globalCompositeOperation: context.globalCompositeOperation, fillStyle: context.fillStyle });
    context.restore = () => Object.assign(context, saved.pop());
    context.createLinearGradient = (...line) => {
        const gradient = { line, stops: [], addColorStop(position, color) { this.stops.push({ position, color }); } };
        calls.push({ type: 'gradient', gradient });
        return gradient;
    };
    context.fillRect = (...rect) => calls.push({ type: 'fill', rect, alpha: context.globalAlpha, composition: context.globalCompositeOperation });
    context.assertBalanced = () => assert.equal(saved.length, 0);
    return context;
}

const dims = { width: 1320, height: 2868 };

test('old projects get a disabled overlay with independent defaults', () => {
    const first = overlays.normalizeScreenshotOverlay(undefined);
    const second = overlays.createDefaultScreenshotOverlay();
    assert.equal(first.enabled, false);
    assert.equal(first.opacity, 100);
    assert.equal(first.gradient.angle, 90);
    first.gradient.stops[0].color = '#ff0000';
    assert.equal(second.gradient.stops[0].color, '#000000');
    assert.equal(overlays.screenshotOverlayPresets[0].gradient.stops[0].color, '#000000');
});

test('saved overlays retain enabled state, zero opacity, custom colors and stop transparency', () => {
    const overlay = { enabled: true, opacity: 0, gradient: { angle: 180, stops: [
        { color: '#123456', position: 15, alpha: 0 }, { color: '#abcdef', position: 85, alpha: 40 }
    ] } };
    assert.equal(overlays.normalizeScreenshotOverlay(overlay), overlay);
    assert.equal(overlay.enabled, true);
    assert.equal(overlay.opacity, 0);
    assert.equal(overlay.gradient.angle, 180);
    assert.equal(overlay.gradient.stops[0].alpha, 0);
    assert.equal(overlay.gradient.stops[1].color, '#abcdef');
});

test('normalizes malformed imported gradients instead of crashing Canvas', () => {
    for (const invalid of [null, false, [], 'gradient']) {
        assert.equal(overlays.normalizeScreenshotOverlay(invalid).enabled, false);
    }
    const overlay = overlays.normalizeScreenshotOverlay({ enabled: true, opacity: Infinity, gradient: { angle: NaN, stops: [
        null, { color: '#fff', position: -12, alpha: 120 }, { color: 'red', position: 300, alpha: -1 }
    ] } });
    assert.equal(overlay.opacity, 100);
    assert.equal(overlay.gradient.angle, 90);
    assert.equal(overlay.gradient.stops[0].color, '#000000');
    assert.equal(overlay.gradient.stops[1].color, '#ffffff');
    assert.equal(overlay.gradient.stops[1].position, 0);
    assert.equal(overlay.gradient.stops[1].alpha, 100);
    assert.equal(overlay.gradient.stops[2].position, 100);
    assert.equal(overlay.gradient.stops[2].alpha, 0);
    assert.equal(overlays.normalizeScreenshotOverlay({ gradient: { stops: [] } }).gradient.stops.length, 2);
});

test('presets remain recognizable after save/load and edits become custom', () => {
    for (const preset of overlays.screenshotOverlayPresets) {
        const overlay = overlays.normalizeScreenshotOverlay(JSON.parse(JSON.stringify({ enabled: true, opacity: 50, gradient: preset.gradient })));
        assert.equal(overlays.getScreenshotOverlayPresetId(overlay), preset.id);
        overlay.gradient.stops[0].position = 11;
        assert.equal(overlays.getScreenshotOverlayPresetId(overlay), 'custom');
    }
});

test('new stops divide the largest gap and interpolate transparency without moving anchors', () => {
    const overlay = overlays.createDefaultScreenshotOverlay();
    for (const expected of [50, 25, 75]) {
        overlays.addScreenshotOverlayStop(overlay);
        assert.equal(overlay.gradient.stops.at(-1).position, expected);
        assert.equal(overlay.gradient.stops.at(-1).alpha, expected);
        assert.equal(overlay.gradient.stops[0].position, 0);
        assert.equal(overlay.gradient.stops[1].position, 100);
    }
});

test('cardinal directions reach the actual canvas edges', () => {
    const close = (actual, expected) => actual.forEach((number, index) => assert.ok(Math.abs(number - expected[index]) < 1e-8));
    close(overlays.getScreenshotOverlayGradientLine(dims, 0), [0, 1434, 1320, 1434]);
    close(overlays.getScreenshotOverlayGradientLine(dims, 90), [660, 0, 660, 2868]);
    close(overlays.getScreenshotOverlayGradientLine(dims, 180), [1320, 1434, 0, 1434]);
    close(overlays.getScreenshotOverlayGradientLine(dims, 270), [660, 2868, 660, 0]);
});

test('diagonal gradients span 0–100% across portrait, landscape, and tablet canvases', () => {
    for (const size of [dims, { width: 2868, height: 1320 }, { width: 2048, height: 2732 }]) {
        for (const angle of [0, 25, 45, 90, 135, 160, 225, 270, 315, 360]) {
            const [x1, y1, x2, y2] = overlays.getScreenshotOverlayGradientLine(size, angle);
            const dx = x2 - x1, dy = y2 - y1;
            const projections = [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]]
                .map(([x, y]) => ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy));
            assert.ok(Math.abs(Math.min(...projections)) < 1e-10);
            assert.ok(Math.abs(Math.max(...projections) - 1) < 1e-10);
        }
    }
});

test('draws over the entire canvas with per-stop alpha and independent overall opacity', () => {
    const context = recordingContext();
    const overlay = overlays.createDefaultScreenshotOverlay();
    overlay.enabled = true; overlay.opacity = 50;
    overlays.drawScreenshotOverlayToContext(context, dims, overlay);
    const gradient = context.calls[0].gradient;
    assert.deepEqual(gradient.stops, [
        { position: 0, color: 'rgba(0, 0, 0, 0)' }, { position: 1, color: 'rgba(0, 0, 0, 1)' }
    ]);
    assert.deepEqual(context.calls[1], { type: 'fill', rect: [0, 0, 1320, 2868], alpha: 0.3, composition: 'source-over' });
    assert.equal(context.globalAlpha, 0.6);
    assert.equal(context.globalCompositeOperation, 'multiply');
    assert.equal(context.fillStyle, '#ff0000');
    context.assertBalanced();
});

test('disabled, zero-opacity, and invalid-size overlays leave pixels and drawing state untouched', () => {
    for (const opacity of [0, 100]) {
        const context = recordingContext();
        const overlay = overlays.createDefaultScreenshotOverlay();
        overlay.opacity = opacity;
        overlay.enabled = opacity === 0;
        overlays.drawScreenshotOverlayToContext(context, dims, overlay);
        assert.equal(context.calls.length, 0);
        assert.equal(context.globalAlpha, 0.6);
        context.assertBalanced();
    }
    const overlay = { ...overlays.createDefaultScreenshotOverlay(), enabled: true };
    for (const size of [{ width: 0, height: 100 }, { width: 100, height: NaN }]) {
        const context = recordingContext();
        overlays.drawScreenshotOverlayToContext(context, size, overlay);
        assert.equal(context.calls.length, 0);
    }
});
