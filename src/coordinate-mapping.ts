import { ClipRegion, Dimensions, ScreenElementRect } from "./robot";

export interface ScreenshotViewport extends ScreenElementRect {
	screen: Dimensions;
}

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

/**
 * Plain-words instruction for a model that reads pixel positions off a
 * screenshot and taps in screen coordinates. The screenshot is usually
 * downscaled, and on iOS the screen is measured in points while a full-size
 * screenshot is in pixels, so the two spaces rarely agree.
 *
 * When the screenshot was clipped to a region, the region's offset is added on
 * top of the scaling.
 *
 * A physical Android PNG may have margins. Its viewport gives the pixels
 * occupied by the logical display, before conversion to tap coordinates.
 *
 * Returns null when a size it needs is unknown, in which case no instruction
 * is better than a wrong one.
 */
export const describeCoordinateMapping = (screenshot: Dimensions, reportedScreen: Dimensions, clip?: ClipRegion, viewport?: ScreenshotViewport | null): string | null => {
	if (!isPositive(screenshot)) {
		return null;
	}

	// a clipped screenshot shows only a region, so positions in it are offset from the screen's origin.
	// the region and the screenshot are enough to map it, so the screen size is not needed here
	if (clip) {
		const clipX = formatRatio(clip.width / screenshot.width);
		const clipY = formatRatio(clip.height / screenshot.height);
		return `Screenshot is ${screenshot.width}x${screenshot.height} and shows the screen region at ${clip.x},${clip.y} sized ${clip.width}x${clip.height}. To tap something you see in this screenshot, multiply its x by ${clipX} and add ${clip.x}, multiply its y by ${clipY} and add ${clip.y}.`;
	}

	if (viewport === null || !isPositive(reportedScreen)) {
		return null;
	}

	const screen = viewport?.screen ?? orientLike(reportedScreen, screenshot);

	if (screenshot.width === screen.width && screenshot.height === screen.height) {
		return `Screenshot is ${screenshot.width}x${screenshot.height} and its coordinates match the screen.`;
	}

	if (viewport && (viewport.width !== screenshot.width || viewport.height !== screenshot.height)) {
		const x = formatRatio(screen.width / viewport.width);
		const y = formatRatio(screen.height / viewport.height);
		return `Screenshot is ${screenshot.width}x${screenshot.height}. Screen coordinates are ${screen.width}x${screen.height}. To tap inside the display, subtract ${viewport.x} from x and ${viewport.y} from y, then multiply x by ${x} and y by ${y}.`;
	}

	const x = formatRatio(screen.width / screenshot.width);
	const y = formatRatio(screen.height / screenshot.height);
	return `Screenshot is ${screenshot.width}x${screenshot.height}. Screen coordinates are ${screen.width}x${screen.height}. To tap something you see in this screenshot, multiply its x by ${x} and y by ${y}.`;
};
