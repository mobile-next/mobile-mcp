import { ClipRegion, Dimensions } from "./robot";

const RATIO_DECIMALS = 3;

const formatRatio = (ratio: number): string => Number(ratio.toFixed(RATIO_DECIMALS)).toString();

const isPositive = (size: Dimensions): boolean => size.width > 0 && size.height > 0;

const isLandscape = (size: Dimensions): boolean => size.width > size.height;

/**
 * The screenshot always shows the display as it is rotated right now, but the
 * reported screen size can be the device's natural (portrait) size even while
 * a landscape app is in front. Taps land in the current rotation's coordinates,
 * so when the two disagree the screen size is turned to match the screenshot.
 */
const orientLike = (screen: Dimensions, screenshot: Dimensions): Dimensions => {
	if (isLandscape(screen) === isLandscape(screenshot)) {
		return screen;
	}

	return { width: screen.height, height: screen.width };
};

export const roundClip = ({ x, y, width, height }: ClipRegion): ClipRegion => ({
	x: Math.round(x),
	y: Math.round(y),
	width: Math.round(width),
	height: Math.round(height),
});

// mobilecli intersects the requested region with the display before resizing.
// A crop can be portrait on a landscape display, so check both rotations.
const visibleClip = (clip: ClipRegion, screen: Dimensions, screenshot: Dimensions): ClipRegion | null => {
	// Compare aspect ratios allowing one pixel of rounding on the resized image.
	const matches = (region: Dimensions): boolean => isPositive(region)
		&& Math.abs(region.width * screenshot.height - region.height * screenshot.width) <= Math.max(region.width, region.height);
	const rounded = roundClip(clip);
	if (!isPositive(screen)) {
		return matches(rounded) ? rounded : null;
	}

	const { x, y, width, height } = rounded;
	const intersect = (w: number, h: number): ClipRegion => ({
		x, y,
		width: Math.min(width, w - x),
		height: Math.min(height, h - y),
	});
	const reported = intersect(screen.width, screen.height);
	const rotated = intersect(screen.height, screen.width);
	if (reported.width === rotated.width && reported.height === rotated.height) {
		return matches(reported) ? reported : null;
	}

	const fitsReported = matches(reported);
	const fitsRotated = matches(rotated);
	if (fitsReported === fitsRotated) {
		return null;
	}

	return fitsReported ? reported : rotated;
};

/**
 * Plain-words instruction for a model that reads pixel positions off a
 * screenshot and taps in screen coordinates. The screenshot is usually
 * downscaled, and on iOS the screen is measured in points while a full-size
 * screenshot is in pixels, so the two spaces rarely agree.
 *
 * When the screenshot was clipped to a region, the region's offset is added on
 * top of the scaling.
 *
 * Returns null when a size it needs is unknown, in which case no instruction
 * is better than a wrong one.
 */
export const describeCoordinateMapping = (screenshot: Dimensions, reportedScreen: Dimensions, clip?: ClipRegion): string | null => {
	if (!isPositive(screenshot)) {
		return null;
	}

	if (clip) {
		const region = visibleClip(clip, reportedScreen, screenshot);
		if (!region) {
			return null;
		}

		const clipX = formatRatio(region.width / screenshot.width);
		const clipY = formatRatio(region.height / screenshot.height);
		return `Screenshot is ${screenshot.width}x${screenshot.height} and shows the screen region at ${region.x},${region.y} sized ${region.width}x${region.height}. To tap something you see in this screenshot, multiply its x by ${clipX} and add ${region.x}, multiply its y by ${clipY} and add ${region.y}.`;
	}

	if (!isPositive(reportedScreen)) {
		return null;
	}

	const screen = orientLike(reportedScreen, screenshot);

	if (screenshot.width === screen.width && screenshot.height === screen.height) {
		return `Screenshot is ${screenshot.width}x${screenshot.height} and its coordinates match the screen.`;
	}

	const x = formatRatio(screen.width / screenshot.width);
	const y = formatRatio(screen.height / screenshot.height);
	return `Screenshot is ${screenshot.width}x${screenshot.height}. Screen coordinates are ${screen.width}x${screen.height}. To tap something you see in this screenshot, multiply its x by ${x} and y by ${y}.`;
};
