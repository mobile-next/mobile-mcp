import { Device, DeviceOptions, expect, test } from "./fixtures";

// public, so that real phones can load it too
const SAMPLE_URL = "https://mobilewright.dev/samples/webview/";
// digits, because a keyboard may capitalize or correct a word
const NAME_TO_TYPE = "2468";
const BROWSERS: Record<DeviceOptions["platform"], string> = {
	android: "com.android.chrome",
	ios: "com.apple.mobilesafari",
};

type ReadOptions = { selector?: string; format?: "text" | "html" };

const greetingUrlFor = (name: string): string => `${SAMPLE_URL}?done=${name}`;

const listTabs = async (device: Device): Promise<string[]> => (await device.call("mobile_browser_list_tabs")).split("\n");

const findVisibleTab = async (device: Device): Promise<string | undefined> => {
	const tabs = await listTabs(device).catch((): string[] => []);
	return tabs.map(tab => tab.match(/^tab=(\S+) visible .* url=https?:/)?.[1]).find(id => id !== undefined);
};

const waitForVisibleTab = async (device: Device): Promise<string> => {
	let tab: string | undefined;
	await expect.poll(async () => tab = await findVisibleTab(device), { timeout: 30_000, message: "a web page is visible in the browser" }).toBeDefined();
	return tab!;
};

// reuses the tab on screen when there is one, so that runs do not pile up tabs on the device
const openSamplePage = async (device: Device, platform: DeviceOptions["platform"]): Promise<string> => {
	await device.call("mobile_launch_app", { packageName: BROWSERS[platform] });
	if (!await findVisibleTab(device)) {
		await device.call("mobile_open_url", { url: SAMPLE_URL });
	}

	const tab = await waitForVisibleTab(device);
	await goTo(device, tab, SAMPLE_URL);
	return tab;
};

const goTo = (device: Device, tab: string, url: string): Promise<string> => device.call("mobile_browser_navigate", { tab, action: "goto", url });

const navigate = (device: Device, tab: string, action: "back" | "forward" | "reload"): Promise<string> => device.call("mobile_browser_navigate", { tab, action });

const readPage = (device: Device, tab: string, options: ReadOptions): Promise<string> => device.call("mobile_browser_get_content", { tab, ...options });

const findNameField = async (device: Device): Promise<string | undefined> => {
	const elements = (await device.call("mobile_list_elements_on_screen")).split("\n");
	// ios reports the label the way css shows it, in upper case
	const nameField = elements.find(element => /EditText .*id="name"|TextField .*label="NAME"/.test(element));
	return nameField?.match(/^@\w+/)?.[0];
};

const tapNameField = async (device: Device): Promise<void> => {
	let ref: string | undefined;
	await expect.poll(async () => ref = await findNameField(device), { timeout: 30_000, message: "the name field is on screen" }).toBeDefined();
	await device.call("mobile_click_on_screen_at_coordinates", { ref: ref! });
};

test("navigates in a tab without opening another one", async ({ device, platform }) => {
	const tab = await openSamplePage(device, platform);
	const tabCount = (await listTabs(device)).length;

	expect(await goTo(device, tab, greetingUrlFor("e2e"))).toContain(`url=${greetingUrlFor("e2e")}`);
	expect(await navigate(device, tab, "back")).toBe(`Page is now title="Sample Login" url=${SAMPLE_URL}`);
	expect(await navigate(device, tab, "forward")).toContain(`url=${greetingUrlFor("e2e")}`);
	expect(await navigate(device, tab, "reload")).toContain(`url=${greetingUrlFor("e2e")}`);

	expect(await listTabs(device)).toHaveLength(tabCount);
});

test("fills a form in the page with the tap and type tools", async ({ device, platform }) => {
	const tab = await openSamplePage(device, platform);
	await tapNameField(device);
	await device.call("mobile_type_keys", { text: NAME_TO_TYPE, submit: true });

	await expect.poll(async () => (await listTabs(device))[0], { timeout: 30_000 }).toContain(`url=${greetingUrlFor(NAME_TO_TYPE)}`);
	expect(await readPage(device, tab, { selector: "h1" })).toBe(`Hello there, ${NAME_TO_TYPE}. You are still in the webview!`);
});

test("reads the text and the html of a page", async ({ device, platform }) => {
	const tab = await openSamplePage(device, platform);

	expect(await readPage(device, tab, {})).toContain("Sample Login");
	expect(await readPage(device, tab, { selector: "button[type=\"submit\"]" })).toBe("Submit");
	expect(await readPage(device, tab, { selector: "h1", format: "html" })).toBe("<h1>Sample Login</h1>");
	await expect(readPage(device, tab, { selector: "#missing" })).rejects.toThrow("No element on the page matches the selector #missing");
});

test("says how to open a browser when none is in the foreground", async ({ device }) => {
	await device.call("mobile_press_button", { button: "HOME" });
	await expect.poll(() => device.call("mobile_browser_list_tabs").catch((error: Error) => error.message), { timeout: 30_000 }).toContain("mobile_open_url");
});
