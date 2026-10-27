## Unreleased
* Feat: Taps, swipes, typing, button presses, `mobile_open_url` and `mobile_launch_app` wait for the screen to settle and report what changed: nothing, new content, a new screen, a dialog, or a scroll, plus what received the touch, the typed field's value and a short diff of elements. Turn it off with `feedback: false` or `MOBILEMCP_ACTION_FEEDBACK=0` ([#450](https://github.com/mobile-next/mobile-mcp/issues/450))

## [1.0.26](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.26) (2027-01-02)
* Chore: Upgrade `mobilewright` to 1.7.0, which brings mobilecli 1.0.33 ([#667](https://github.com/mobile-next/mobile-mcp/pull/667))
* Fix: Android `mobile_list_available_devices` lists an Android 11 emulator under its AVD name, as newer ones are. Its adb serial, such as `emulator-5554`, no longer works as a device id ([mobilecli#750](https://github.com/mobile-next/mobilecli/pull/750)), reported by [@YichengQiao](https://github.com/YichengQiao), thanks to [@wswebcreation](https://github.com/wswebcreation)
* Fix: Android `mobile_type_keys` takes `\b` and `\x7F` anywhere in the text, and presses Backspace and forward delete for them. Text such as `hello\b\b` failed before ([mobilecli#782](https://github.com/mobile-next/mobilecli/pull/782))

## [1.0.25](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.25) (2026-12-30)
* Chore: Upgrade `mobilewright` to 1.6.0, which brings mobilecli 1.0.32 ([#634](https://github.com/mobile-next/mobile-mcp/pull/634), [#660](https://github.com/mobile-next/mobile-mcp/pull/660))
* Fix: iOS `mobile_type_keys` no longer crashes the agent on text that contains `%` ([GHSA-28xg-p2fw-5rh8](https://github.com/mobile-next/mobilecli/security/advisories/GHSA-28xg-p2fw-5rh8)), thanks to [@a1573595](https://github.com/a1573595)
* Fix: iOS `mobile_clear_app_data` works twice in a row on a simulator ([mobilecli#688](https://github.com/mobile-next/mobilecli/pull/688)), thanks to [@m-landowski](https://github.com/m-landowski)
* Fix: iOS `mobile_press_button` fails for `VOLUME_UP` and `VOLUME_DOWN` on a simulator, which has no volume buttons, instead of reporting success ([mobilecli#703](https://github.com/mobile-next/mobilecli/pull/703)), thanks to [@a1573595](https://github.com/a1573595)
* Fix: iOS `mobile_fold_device` says to reinstall the agent when it is too old, instead of `Method not found` ([mobilecli#722](https://github.com/mobile-next/mobilecli/pull/722)), thanks to [@a1573595](https://github.com/a1573595)
* Fix: Android accessibility services such as TalkBack, password managers and dictation keep running while the device is in use ([mobilecli#771](https://github.com/mobile-next/mobilecli/pull/771)), thanks to [@YichengQiao](https://github.com/YichengQiao)
* Fix: Android `mobile_list_elements_on_screen` no longer fails on emulators with a debuggable system image when an element disappears while the screen is read ([mobilecli#770](https://github.com/mobile-next/mobilecli/pull/770)), thanks to [@YichengQiao](https://github.com/YichengQiao)
* Fix: Android `mobile_list_elements_on_screen` lists a web page with a title as one WebView instead of two nested ones ([mobilecli#739](https://github.com/mobile-next/mobilecli/pull/739)), thanks to [@a1573595](https://github.com/a1573595)
* Fix: Android `mobile_list_available_devices` finds the emulators in `ANDROID_AVD_HOME` when it is set ([mobilecli#775](https://github.com/mobile-next/mobilecli/pull/775)), thanks to [@YichengQiao](https://github.com/YichengQiao)
* Fix: Windows no longer waits 10 seconds and fails when the mobilecli daemon restarts after an upgrade ([mobilecli#680](https://github.com/mobile-next/mobilecli/pull/680)), thanks to [@YichengQiao](https://github.com/YichengQiao)

## [1.0.24](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.24) (2026-12-24)
* Fix: `mobile_set_location` sets a latitude south of the equator ([#627](https://github.com/mobile-next/mobile-mcp/pull/627)), thanks to [@zuraiz-anjum](https://github.com/zuraiz-anjum)
* Fix: Android raw screen dumps work when the device falls back to UiAutomator XML ([#623](https://github.com/mobile-next/mobile-mcp/pull/623)), thanks to [@YichengQiao](https://github.com/YichengQiao)
* Docs: the `mobile_fold_device` hinge `angle` is described as working on any foldable, not only iOS ([#611](https://github.com/mobile-next/mobile-mcp/pull/611)), thanks to [@astra-sketch](https://github.com/astra-sketch)

## [1.0.23](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.23) (2026-12-17)
* Chore: Upgrade `mobilewright` to 1.3.0, which brings mobilecli 1.0.29 ([#613](https://github.com/mobile-next/mobile-mcp/pull/613))
* Fix: `mobile_type_keys` and `mobile_clipboard` send text that starts with a dash ([#591](https://github.com/mobile-next/mobile-mcp/pull/591)), thanks to [@opfrags](https://github.com/opfrags)
* Fix: the `MOBILEMCP_AUTH` bearer token is compared in constant time ([#603](https://github.com/mobile-next/mobile-mcp/pull/603)), thanks to [@ofri-peretz](https://github.com/ofri-peretz)
* Fix: crash report ids that start with a hyphen are rejected ([#606](https://github.com/mobile-next/mobile-mcp/pull/606))
* Perf: Android `mobile_list_elements_on_screen` is 2 to 7 times faster for most apps ([mobilecli#647](https://github.com/mobile-next/mobilecli/pull/647)), thanks to [@wswebcreation](https://github.com/wswebcreation)
* Perf: iOS `mobile_list_elements_on_screen` is about 3 times faster on a simulator, and no longer lists the status bar ([mobilecli#656](https://github.com/mobile-next/mobilecli/pull/656)), thanks to [@wswebcreation](https://github.com/wswebcreation)
* Fix: iOS reads the screen once the app's animations end, for at most 2 seconds, so a tap on a sheet or alert that has just opened is no longer lost ([mobilecli#668](https://github.com/mobile-next/mobilecli/pull/668)), thanks to [@wswebcreation](https://github.com/wswebcreation)
* Fix: iOS taps land in the right place while an app is busy, and in iPhone-only apps on an iPad in landscape ([mobilecli#654](https://github.com/mobile-next/mobilecli/pull/654)), thanks to [@winchesterdeeplay](https://github.com/winchesterdeeplay)
* Fix: iOS simulators keep the app in front when the agent starts, and no longer bring back an app that was just left for the home screen ([mobilecli#662](https://github.com/mobile-next/mobilecli/pull/662), [mobilecli#666](https://github.com/mobile-next/mobilecli/pull/666))
* Fix: iOS real devices mount the developer disk image themselves, for example after a restart ([mobilecli#658](https://github.com/mobile-next/mobilecli/pull/658))
* Fix: iOS screen recording works on iOS 27 ([mobilecli#660](https://github.com/mobile-next/mobilecli/pull/660))

## [1.0.22](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.22) (2026-12-10)
* Feat: `mobile_fill_text` replaces the focused text field's text, or clears it with `""` ([#587](https://github.com/mobile-next/mobile-mcp/pull/587)), thanks to [@opfrags](https://github.com/opfrags)
* Feat: a wrapping package can set the server and package name with `MOBILEMCP_SERVER_NAME` and `MOBILEMCP_PACKAGE_NAME` ([#596](https://github.com/mobile-next/mobile-mcp/pull/596))
* Chore: Upgrade `mobilewright` to 1.1.0, which brings mobilecli 1.0.27 ([#598](https://github.com/mobile-next/mobile-mcp/pull/598))
* Fix: agent port availability is checked on 127.0.0.1, where agents listen ([mobilecli#630](https://github.com/mobile-next/mobilecli/pull/630))
* Feat: iOS 27 support; the minimum supported iOS version is now 15 ([mobilecli#626](https://github.com/mobile-next/mobilecli/pull/626))
* Fix: iOS `mobile_list_crashes` lists simulator crash reports ([mobilecli#631](https://github.com/mobile-next/mobilecli/pull/631))
* Fix: Android screen recording and streaming work at the same time ([mobilecli#624](https://github.com/mobile-next/mobilecli/pull/624))
* Fix: Android finds Chrome without waiting on frozen apps ([mobilecli#638](https://github.com/mobile-next/mobilecli/pull/638))

## [1.0.21](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.21) (2026-11-30)
* Chore: Upgrade `mobilewright` to 0.0.73, which brings mobilecli 1.0.25 ([#583](https://github.com/mobile-next/mobile-mcp/pull/583))
* Fix: iOS real devices report device info without the agent installed ([mobilecli#604](https://github.com/mobile-next/mobilecli/pull/604))
* Fix: iOS `mobile_set_orientation` no longer fails, and apps with unresolved bundle ids are skipped ([mobilecli#599](https://github.com/mobile-next/mobilecli/pull/599))
* Fix: iOS re-signing skips revoked signing certificates ([mobilecli#571](https://github.com/mobile-next/mobilecli/pull/571))
* Feat: Android screen recording on real devices has no 180-second cap, and files are about 5 times smaller ([mobilecli#608](https://github.com/mobile-next/mobilecli/pull/608))
* Fix: Android finds adb under `ANDROID_SDK_ROOT` and the default Linux SDK path ([mobilecli#610](https://github.com/mobile-next/mobilecli/pull/610)), thanks to [@viftode4](https://github.com/viftode4)
* Fix: Android `mobile_clipboard` no longer fails on some devices ([mobilecli#613](https://github.com/mobile-next/mobilecli/pull/613)), thanks to [@viftode4](https://github.com/viftode4)
* Fix: Android `mobile_list_elements_on_screen` keeps a WebView that has no label or resource-id ([mobilecli#600](https://github.com/mobile-next/mobilecli/pull/600))
* Fix: Android devices whose Android version cannot be read are still listed ([mobilecli#593](https://github.com/mobile-next/mobilecli/pull/593))

## [1.0.20](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.20) (2026-11-24)
* Feat: Setting standard `DO_NOT_TRACK=1` disables telemetry (previous env variables work as well) ([#577](https://github.com/mobile-next/mobile-mcp/pull/577))
* Fix: Output paths are validated by their real parent directory, and files are written to that path ([#578](https://github.com/mobile-next/mobile-mcp/pull/578), [#572](https://github.com/mobile-next/mobile-mcp/pull/572)), thanks to [@FFXFF1](https://github.com/FFXFF1)
* Chore: Upgrade mobilewright to 0.0.72 ([#579](https://github.com/mobile-next/mobile-mcp/pull/579))

## [1.0.19](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.19) (2026-11-22)
* Feat: `mobile_launch_app` passes launch arguments and environment variables to the app ([#523](https://github.com/mobile-next/mobile-mcp/pull/523))
* Feat: Note device available when listing remote devices ([#569](https://github.com/mobile-next/mobile-mcp/pull/569))
* Feat: Each release has a Claude Desktop (.mcpb) bundle attached ([#568](https://github.com/mobile-next/mobile-mcp/pull/568))
* Fix: Bug fixes when installing with pnpm ([#486](https://github.com/mobile-next/mobile-mcp/pull/486)), thanks to [@Cassian433](https://github.com/Cassian433)

## [1.0.18](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.18) (2026-11-18)
* Feat: New `mobile_drag_on_screen` tool drags one finger between two points, each given as coordinates or an element ref ([#560](https://github.com/mobile-next/mobile-mcp/pull/560), [#527](https://github.com/mobile-next/mobile-mcp/pull/527)), thanks to [@yishair-investing](https://github.com/yishair-investing)
* Feat: `mobile_take_screenshot` accepts a `clip` region to capture only part of the screen ([#561](https://github.com/mobile-next/mobile-mcp/pull/561))
* Feat: `mobile_take_screenshot` can run as a step in `mobile_batch_commands` ([#562](https://github.com/mobile-next/mobile-mcp/pull/562))
* Feat: `mobile_batch_commands` accepts a `delay` step to wait between steps ([#563](https://github.com/mobile-next/mobile-mcp/pull/563))
* Fix: `mobile_double_tap_on_screen` sends a single native double tap instead of two separate taps ([#560](https://github.com/mobile-next/mobile-mcp/pull/560), [#565](https://github.com/mobile-next/mobile-mcp/pull/565))
* Fix: Flutter UI dumps leave out offstage render subtrees ([mobilecli#580](https://github.com/mobile-next/mobilecli/pull/580)), thanks to [@miro-park-cupix](https://github.com/miro-park-cupix)
* Fix(ios): A device paired over both USB and Wi-Fi uses the USB entry ([mobilecli#541](https://github.com/mobile-next/mobilecli/pull/541)), thanks to [@Raymondhou0917](https://github.com/Raymondhou0917)
* Fix(ios): Agent bundle identifiers derived from the provisioning profile are supported ([mobilecli#544](https://github.com/mobile-next/mobilecli/pull/544)), thanks to [@wackazong](https://github.com/wackazong)
* Fix(ios): Signing under a wildcard profile uses the real application-identifier, so upgrades over an installed app succeed ([mobilecli#569](https://github.com/mobile-next/mobilecli/pull/569))
* Fix(ios): Screen size, screenshots and the UI tree follow the foreground app's orientation ([devicekit-ios#107](https://github.com/mobile-next/devicekit-ios/pull/107)), thanks to [@edusperoni](https://github.com/edusperoni)
* Fix(android): `adb.exe` is picked on Windows from `process.platform` ([#551](https://github.com/mobile-next/mobile-mcp/pull/551)), thanks to [@bilkod](https://github.com/bilkod)
* Fix(android): `mobile_open_url` reports an error when no app can open the URL ([mobilecli#574](https://github.com/mobile-next/mobilecli/pull/574))
* Fix(android): Devices whose adb serial contains a space are listed ([mobilecli#583](https://github.com/mobile-next/mobilecli/pull/583)), thanks to [@malua](https://github.com/malua)
* Chore: Upgrade `mobilewright` to 0.0.70, which brings mobilecli 1.0.24 ([#560](https://github.com/mobile-next/mobile-mcp/pull/560))

## [1.0.17](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.17) (2026-11-11)
* Fix: The tap coordinate hint now matches the screenshot's orientation, so taps land correctly on landscape apps ([#454](https://github.com/mobile-next/mobile-mcp/pull/454)), thanks to [@nongvantinh](https://github.com/nongvantinh)
* Chore: Upgrade `mobilewright` to 0.0.69, which brings mobilecli 1.0.23 ([#556](https://github.com/mobile-next/mobile-mcp/pull/556))
* Feat: iOS real devices inject the agent over the debug proxy instead of lldb, which is much faster ([mobilecli#559](https://github.com/mobile-next/mobilecli/pull/559))
* Fix: iOS finds the agent again after the daemon exits ([mobilecli#562](https://github.com/mobile-next/mobilecli/pull/562))
* Feat: Android `mobile_list_elements_on_screen` leaves out System UI elements ([mobilecli#556](https://github.com/mobile-next/mobilecli/pull/556))
* Fix: Android reports the screen size and orientation the display is rotated to ([mobilecli#545](https://github.com/mobile-next/mobilecli/pull/545)), thanks to [@edusperoni](https://github.com/edusperoni)

## [1.0.16](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.16) (2026-11-02)
* Feat: `mobile_list_elements_on_screen` accepts `format: "raw"` to return the unfiltered platform UI hierarchy, including parent nodes and values the compact output drops ([#548](https://github.com/mobile-next/mobile-mcp/pull/548)), thanks to [@ProgramComputer](https://github.com/ProgramComputer)
* Chore: Telemetry events are capped per user per day ([#547](https://github.com/mobile-next/mobile-mcp/pull/547))
* Chore: Upgrade `mobilewright` to 0.0.68, which brings mobilecli 1.0.22 ([#546](https://github.com/mobile-next/mobile-mcp/pull/546))
* Fix: Flutter UI dumps no longer fail when `Offset.zero` expires mid-dump ([mobilecli#546](https://github.com/mobile-next/mobilecli/pull/546)), thanks to [@aluedeke](https://github.com/aluedeke)
* Perf: iOS Simulator UI dumps are faster, skipping simctl and a deep snapshot before each dump ([mobilecli#523](https://github.com/mobile-next/mobilecli/pull/523)), thanks to [@avilashp-sportsbet](https://github.com/avilashp-sportsbet)
* Fix: Android in-app agent is built for x86_64 too, so x86 emulators work ([mobilecli#547](https://github.com/mobile-next/mobilecli/pull/547)), thanks to [@aluedeke](https://github.com/aluedeke)

## [1.0.15](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.15) (2026-10-30)
* Feat: `mobile_clear_app_data` clears an app's data on Android and iOS Simulator ([#524](https://github.com/mobile-next/mobile-mcp/pull/524))
* Fix: `mobile_save_screenshot` and `mobile_get_device_logs` replace the output file by rename, so a hard link at `saveTo` is never written through ([#533](https://github.com/mobile-next/mobile-mcp/pull/533)), thanks to [@Daniel-GrunbergerCA](https://github.com/Daniel-GrunbergerCA)
* Chore: Upgrade `@modelcontextprotocol/node` to 2.1.2 ([#539](https://github.com/mobile-next/mobile-mcp/pull/539))

## [1.0.14](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.14) (2026-10-26)
* Feat: `npx @mobilenext/mobile-mcp@latest install` detects the MCP clients on the machine and adds mobile-mcp to the ones you pick, or to all of them with `--yes` ([#531](https://github.com/mobile-next/mobile-mcp/pull/531))

## [1.0.13](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.13) (2026-10-24)
* Fix: `get_more_tools` is only offered when no other tool fits a mobile device, testing or development task, instead of on any task that might benefit from it ([#519](https://github.com/mobile-next/mobile-mcp/pull/519))
* Chore: Upgrade `@modelcontextprotocol/server` to 2.4.0 and `@modelcontextprotocol/express` to 2.0.2 ([#528](https://github.com/mobile-next/mobile-mcp/pull/528))

## [1.0.12](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.12) (2026-10-18)
* Feat: `mobile_get_foreground_app` reports the focused activity on Android and the view controller on iOS ([#512](https://github.com/mobile-next/mobile-mcp/pull/512))
* Fix: Large UI dumps no longer fail with `ENOBUFS` when reading mobilecli's output ([#518](https://github.com/mobile-next/mobile-mcp/pull/518)), thanks to [@whitelancefly](https://github.com/whitelancefly) and [@DanielMcSheehy](https://github.com/DanielMcSheehy)
* Fix: `mobile_swipe_on_screen` rejects a swipe that gives only one of `x` and `y`, instead of silently swiping from the center ([#477](https://github.com/mobile-next/mobile-mcp/pull/477))
* Fix(Android): Typed text starting with `#` or `~` is no longer dropped or expanded by the device shell for legacy adb ([#502](https://github.com/mobile-next/mobile-mcp/pull/502)), thanks to [@sxh313](https://github.com/sxh313)
* Chore: Upgrade mobilewright to 0.0.67 ([#517](https://github.com/mobile-next/mobile-mcp/pull/517))

## [1.0.11](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.11) (2026-10-14)
* Security: Output paths are resolved through every symlink before checking the allowed directories, so a symlink can no longer redirect a screenshot, log or recording outside them ([#506](https://github.com/mobile-next/mobile-mcp/pull/506)), thanks to [@ppjsw](https://github.com/ppjsw), [@TBernard97](https://github.com/TBernard97), [@barnessomer](https://github.com/barnessomer) and [@arpitjain099](https://github.com/arpitjain099)
* Security: Output paths with a symlink cycle or too many levels of symbolic links are rejected ([#507](https://github.com/mobile-next/mobile-mcp/pull/507)), thanks to [@TBernard97](https://github.com/TBernard97), [@barnessomer](https://github.com/barnessomer) and [@arpitjain099](https://github.com/arpitjain099)
* Security: The filesystem root and the home directory are never treated as an allowed output directory, even when the server is started from them ([#508](https://github.com/mobile-next/mobile-mcp/pull/508)), thanks to [@barnessomer](https://github.com/barnessomer)
* Security: Screenshots and device logs are written with `O_NOFOLLOW`, so a symlink planted after validation cannot redirect the write ([#509](https://github.com/mobile-next/mobile-mcp/pull/509)), thanks to [@barnessomer](https://github.com/barnessomer) and [@arpitjain099](https://github.com/arpitjain099)
* Security: Screen recordings are recorded into a private directory and moved to the output when done, never written through a symlink ([#510](https://github.com/mobile-next/mobile-mcp/pull/510)), thanks to [@barnessomer](https://github.com/barnessomer)
* Fix: `mobile_open_url` accepts a url with an upper-case scheme, such as `HTTPS://` ([#478](https://github.com/mobile-next/mobile-mcp/pull/478))
* Fix: `mobile_swipe_on_screen` rejects a non-positive swipe distance ([#499](https://github.com/mobile-next/mobile-mcp/pull/499))
* Fix: The build script works on Windows ([#501](https://github.com/mobile-next/mobile-mcp/pull/501))
* Fix: `mobile_press_button` lists every button it accepts, per platform, including `BACKSPACE`, `APP_SWITCH`, `POWER` and `LOCK` ([#500](https://github.com/mobile-next/mobile-mcp/pull/500))
* Fix(iOS): The agent is installed automatically on a simulator that does not have it yet ([#498](https://github.com/mobile-next/mobile-mcp/pull/498)), thanks to [@sxh313](https://github.com/sxh313)
* Chore: Upgrade mobilewright to 0.0.66 ([#505](https://github.com/mobile-next/mobile-mcp/pull/505))

## [1.0.10](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.10) (2026-10-11)
* Feat: Add `get_more_tools`, so an agent can report a capability mobile-mcp is missing ([#491](https://github.com/mobile-next/mobile-mcp/pull/491))
* Fix: A tool that fails with an actionable error now returns `isError: true`, instead of looking like a success ([#495](https://github.com/mobile-next/mobile-mcp/pull/495)), thanks to [@ppjsw](https://github.com/ppjsw)
* Fix: `mobile_long_press_on_screen_at_coordinates` accepts a fractional `duration`, rounding it instead of failing ([#476](https://github.com/mobile-next/mobile-mcp/pull/476))
* Fix(iOS): `mobile_list_elements_on_screen` returns elements again in legacy robot mode with current WebDriverAgent ([#496](https://github.com/mobile-next/mobile-mcp/pull/496)), thanks to [@tripleyoung](https://github.com/tripleyoung)
* Chore: Upgrade mobilewright to 0.0.65, which bundles mobilecli 1.0.19 ([#493](https://github.com/mobile-next/mobile-mcp/pull/493))

## [1.0.9](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.9) (2026-10-09)
* Feat: `mobile_list_available_devices` points to the remote cloud fleet when no local device is available, and the agent asks before using one ([#472](https://github.com/mobile-next/mobile-mcp/pull/472))
* Feat: `mobile_double_tap_on_screen` and `mobile_long_press_on_screen_at_coordinates` accept `ref`, like `mobile_click_on_screen_at_coordinates` ([#471](https://github.com/mobile-next/mobile-mcp/pull/471))
* Fix: `mobile_uninstall_app` takes `packageName` instead of `bundle_id`, matching `mobile_launch_app` and `mobile_terminate_app` ([#471](https://github.com/mobile-next/mobile-mcp/pull/471))
* Fix: `mobile_type_keys` no longer requires `submit`, it defaults to `false` ([#471](https://github.com/mobile-next/mobile-mcp/pull/471))
* Fix: Tool descriptions no longer name tools that do not exist, and `mobile_batch_commands` lists the tools it accepts as steps ([#471](https://github.com/mobile-next/mobile-mcp/pull/471))
* Fix: `mobile_get_device_logs` matches filters case-insensitively, and the message as a substring ([mobilecli#483](https://github.com/mobile-next/mobilecli/pull/483))
* Fix: `mobile_press_button` accepts button names case-insensitively ([mobilecli#479](https://github.com/mobile-next/mobilecli/pull/479))
* Fix(iOS): `mobile_terminate_app` on a simulator reports "process not found" or "not installed" instead of a simctl exit status ([mobilecli#493](https://github.com/mobile-next/mobilecli/pull/493))
* Fix(iOS): `mobile_list_crashes` lists only the simulator's own crash reports, not the host's ([mobilecli#482](https://github.com/mobile-next/mobilecli/pull/482))
* Fix(Android): The device stays in touch mode while typing text ([mobilecli#492](https://github.com/mobile-next/mobilecli/pull/492))
* Chore: Upgrade mobilewright to 0.0.64, which bundles mobilecli 1.0.18 ([#475](https://github.com/mobile-next/mobile-mcp/pull/475))

## [1.0.8](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.8) (2026-10-02)
* Feat: mobile-mcp is now a Claude Code plugin, and it brings `/mobile-mirror`: the device's live screen in a pane, where you can tap, type, and press Home/Back/App Switch, or open a URL (Claude Code in Ghostty or kitty). See the [README](https://github.com/mobile-next/mobile-mcp#installation-and-configuration) for plugin installation instructions ([#468](https://github.com/mobile-next/mobile-mcp/pull/468))

## [1.0.7](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.7) (2026-10-01)
* Fix: `server/discover` is answered for protocol revision 2026-07-28 instead of `Method not found` ([#451](https://github.com/mobile-next/mobile-mcp/pull/451), [#463](https://github.com/mobile-next/mobile-mcp/pull/463)), thanks to [@rahul05ranjan](https://github.com/rahul05ranjan)
* Fix: `mobile_list_elements_on_screen` raises an actionable error instead of a raw `TypeError` when the screen has no elements, e.g. an Android device with its screen off ([#457](https://github.com/mobile-next/mobile-mcp/pull/457)), thanks to [@Yi-111-a](https://github.com/Yi-111-a)
* Fix: `mobile_long_press_on_screen_at_coordinates` rejects a negative duration ([mobilecli#474](https://github.com/mobile-next/mobilecli/pull/474))
* Fix: No more orphan mobilecli server, signals are forwarded to the binary ([mobilecli#475](https://github.com/mobile-next/mobilecli/pull/475))
* Fix(iOS): Landscape screenshots are rotated in the pixels, not with an EXIF tag ([devicekit-ios#93](https://github.com/mobile-next/devicekit-ios/pull/93))
* Fix(iOS): `mobile_get_screen_size` reports the unfolded screen size on foldable simulators ([devicekit-ios#91](https://github.com/mobile-next/devicekit-ios/pull/91))
* Fix(iOS): Fail fast when the agent server can't start ([devicekit-ios#94](https://github.com/mobile-next/devicekit-ios/pull/94))
* Feat(iOS): `DEVICEKIT_LISTEN_HOST` accepts multiple addresses, including IPv6 ([devicekit-ios#92](https://github.com/mobile-next/devicekit-ios/pull/92)), thanks to [@hillct](https://github.com/hillct)
* Fix(Android): `mobile_open_url` keeps the whole URL, values after `&` were missing ([mobilecli#472](https://github.com/mobile-next/mobilecli/pull/472))
* Fix(Android): Stop the device server when idle or when the daemon exits, freeing uiautomator ([mobilecli#476](https://github.com/mobile-next/mobilecli/pull/476))
* Fix(Android): Quote package names passed to adb shell, preventing injection ([mobilecli#471](https://github.com/mobile-next/mobilecli/pull/471))

## [1.0.6](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.6) (2026-09-30)
* Feat: `mobile_fold_device` folds and unfolds foldable devices by posture (`folded`, `half-open`, `open`) or hinge angle; supports iPhone Duo simulators and foldable Android emulators ([#458](https://github.com/mobile-next/mobile-mcp/pull/458))

## [1.0.5](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.5) (2026-09-23)
* Feat: Server instructions telling clients to pick a device first, read the screen via `mobile_list_elements_on_screen`, batch round-trips, and release remote devices when done ([#445](https://github.com/mobile-next/mobile-mcp/pull/445))
* Fix: Recordings from `mobile_stop_screen_recording` are playable mp4s; streams with B-frames used to decode as one frame lasting hundreds of hours ([mobilecli#430](https://github.com/mobile-next/mobilecli/pull/430))
* Fix: Don't hang on a locked keyring when reading credentials; time out after 3s and continue without remote devices ([mobilecli#408](https://github.com/mobile-next/mobilecli/pull/408)), thanks to [@EnglandLobster](https://github.com/EnglandLobster)
* Perf(iOS): Stop tearing down and relaunching the agent on every call ([mobilecli#406](https://github.com/mobile-next/mobilecli/pull/406)), thanks to [@bjjeong](https://github.com/bjjeong)
* Feat(iOS): Slider, picker, alert, list and navigation elements are kept in `mobile_list_elements_on_screen` ([mobilecli#440](https://github.com/mobile-next/mobilecli/pull/440))
* Feat(iOS): `mobile_get_foreground_app` reports the on-screen view controller as the activity ([mobilecli#405](https://github.com/mobile-next/mobilecli/pull/405))
* Feat(iOS): Screenshots and screen recording can run at the same time ([mobilecli#429](https://github.com/mobile-next/mobilecli/pull/429))
* Fix(iOS): Clipboard on simulators works on iOS 26.5, where `simctl pbcopy` silently left it empty ([mobilecli#425](https://github.com/mobile-next/mobilecli/pull/425))
* Fix(iOS): Restore iOS 14 support ([devicekit-ios#75](https://github.com/mobile-next/devicekit-ios/pull/75), [devicekit-ios#76](https://github.com/mobile-next/devicekit-ios/pull/76)), thanks to [@hakanor](https://github.com/hakanor)
* Perf(Android): Tap, long press, swipe, buttons and typing go through the embedded agent instead of `adb shell input`, which forked a JVM per call ([mobilecli#412](https://github.com/mobile-next/mobilecli/pull/412)), thanks to [@akexorcist](https://github.com/akexorcist)
* Fix(Android): `mobile_get_foreground_app` reports the real app name and focused activity, including on devices with more than one display ([mobilecli#403](https://github.com/mobile-next/mobilecli/pull/403), [mobilecli#423](https://github.com/mobile-next/mobilecli/pull/423)), thanks to [@akexorcist](https://github.com/akexorcist)
* Fix(Android): `mobile_list_elements_on_screen` is no longer stale after fast content changes, such as a Compose `LazyRow` loading ([mobilecli#439](https://github.com/mobile-next/mobilecli/pull/439))
* Fix(Android): Screenshots and recording work on Android 12 and 13 ([mobilecli#435](https://github.com/mobile-next/mobilecli/pull/435))
* Fix(Android): Apps and urls launch on the default display ([mobilecli#442](https://github.com/mobile-next/mobilecli/pull/442))
* Fix(Android): Agents are reachable when the adb server runs on another host ([mobilecli#434](https://github.com/mobile-next/mobilecli/pull/434))
* Chore: Log the mobile-mcp and MCP SDK versions on stdio startup ([#445](https://github.com/mobile-next/mobile-mcp/pull/445))
* Chore: Migrate to the MCP TypeScript SDK v2 package split (`@modelcontextprotocol/server`, `/node`, `/express`); no protocol or transport change, v1 clients keep working ([#445](https://github.com/mobile-next/mobile-mcp/pull/445), based on [#400](https://github.com/mobile-next/mobile-mcp/pull/400) by [@anxkhn](https://github.com/anxkhn))

## [1.0.4](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.4) (2026-09-13)
* Feat: Serve Streamable HTTP on `--listen` at `/mcp`; the removed `/sse` endpoint now returns 410 with a migration note ([#441](https://github.com/mobile-next/mobile-mcp/pull/441))
* Fix: Every `mobile_take_screenshot` result now states how to convert positions in the screenshot into screen coordinates, so taps derived from downscaled screenshots land where intended ([#440](https://github.com/mobile-next/mobile-mcp/pull/440), closes [#29](https://github.com/mobile-next/mobile-mcp/issues/29), [#163](https://github.com/mobile-next/mobile-mcp/issues/163))

## [1.0.3](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.3) (2026-09-08)
* Feat: Add `mobile_batch_commands` tool to run several tools in one call for major performance boost ([#427](https://github.com/mobile-next/mobile-mcp/pull/427))
* Feat: Request to list elements (refresh) after commands end, to sync state ([#427](https://github.com/mobile-next/mobile-mcp/pull/427))
* Feat: Click on element by `@ref` from `mobile_list_elements_on_screen` ([#429](https://github.com/mobile-next/mobile-mcp/pull/429))
* Feat: Text format for `mobile_list_elements_on_screen`, now the default, ~5x smaller than json ([#431](https://github.com/mobile-next/mobile-mcp/pull/431))
* Feat: Add geo location, clipboard and device logs tools ([#423](https://github.com/mobile-next/mobile-mcp/pull/423))
* Feat: Add `mobile_get_foreground_app` tool ([#420](https://github.com/mobile-next/mobile-mcp/pull/420))
* Feat: Scale screenshots natively via mobilecli, drop sips/imagemagick ([#418](https://github.com/mobile-next/mobile-mcp/pull/418))
* Feat: Agent Plugin packaging, mobile-automation skill, MCPB bundle and Smithery CI ([#416](https://github.com/mobile-next/mobile-mcp/pull/416), [#415](https://github.com/mobile-next/mobile-mcp/pull/415))
* Feat: Run device commands through a background daemon over a unix socket for a major performance boost ([mobilecli#384](https://github.com/mobile-next/mobilecli/pull/384))
* Feat: Dump Flutter UI via the Dart VM service with semantics and element types ([mobilecli#365](https://github.com/mobile-next/mobilecli/pull/365), [mobilecli#389](https://github.com/mobile-next/mobilecli/pull/389))
* Perf: Cache Robot per device id ([#430](https://github.com/mobile-next/mobile-mcp/pull/430))
* Fix: Keep ref, selected, checked and enabled on screen elements ([#421](https://github.com/mobile-next/mobile-mcp/pull/421))
* Fix: Validate install path, coordinates and mobilecli JSON output ([#425](https://github.com/mobile-next/mobile-mcp/pull/425))
* Fix: Resolve mobilecli binary from scoped `@mobilenext` packages ([#419](https://github.com/mobile-next/mobile-mcp/pull/419))
* Chore: Correct destructive/readOnly tool annotation hints ([#408](https://github.com/mobile-next/mobile-mcp/pull/408))
* Docs: Translate README to Japanese and Simplified Chinese ([#426](https://github.com/mobile-next/mobile-mcp/pull/426))
* Chore: Upgrade bundled mobilecli from 1.0.0 to 1.0.9 ([#417](https://github.com/mobile-next/mobile-mcp/pull/417), [#428](https://github.com/mobile-next/mobile-mcp/pull/428))
* Feat: Per-platform npm packages, npm now downloads only the binary for the current platform ([mobilecli#134](https://github.com/mobile-next/mobilecli/pull/134))
* Feat: On-screen keyboard excluded from `dump ui` by default, use `full` boolean to include it ([mobilecli#398](https://github.com/mobile-next/mobilecli/pull/398))
* Fix(iOS): Don't fail device listing when one device is untrusted ([mobilecli#373](https://github.com/mobile-next/mobilecli/pull/373))
* Feat(Android): Device Kit agent is now embedded, no APK install required ([mobilecli#387](https://github.com/mobile-next/mobilecli/pull/387))
* Perf(Android): Faster screenshots and view tree snapshots via on-device agent ([mobilecli#368](https://github.com/mobile-next/mobilecli/pull/368))

## [1.0.2](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.2) (2026-08-09)
* Fix: Round coordinates before passing them to mobilecli ([#403](https://github.com/mobile-next/mobile-mcp/pull/403)), thanks to [@a1573595](https://github.com/a1573595)
* Fix(android): Recurse into mobilecli children when listing UI elements ([#406](https://github.com/mobile-next/mobile-mcp/pull/406))

## [1.0.1](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.1) (2026-08-06)
* Feat(cloud): Improve remote device MCP tools and add Mobile Next Cloud logi ([#398](https://github.com/mobile-next/mobile-mcp/pull/398))

## [1.0.0](https://github.com/mobile-next/mobile-mcp/releases/tag/1.0.0) (2026-08-02)

**BREAKING CHANGE**
Starting from version 1.0.0, mobilecli is used as the backend, instead of the old typescript code.
If you see any regression, please let us know immediately through a github issue (https://github.com/mobile-next/mobile-mcp/issues)
You can use environment variable `MOBILEMCP_LEGACY_ROBOT` to force old implementation. Legacy code will be removed 1 month from this notice.

* Feat: Route devices through mobilecli by default ([#396](https://github.com/mobile-next/mobile-mcp/pull/396))

## [0.0.62](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.62) (2026-07-11)
* iOS: Support "-" (hyphen) in iOS bundle identifier ([#377](https://github.com/mobile-next/mobile-mcp/pull/377)), thanks to [@TsurP](https://github.com/TsurP)
* Fix: Properly resolve symlinks for paths allowlist ([#377](https://github.com/mobile-next/mobile-mcp/pull/377)), thanks to [@TsurP](https://github.com/TsurP)
* Fix: Node v20 is required ([#375](https://github.com/mobile-next/mobile-mcp/pull/375))
* Android: Get screen density of Android devices ([#162](https://github.com/mobile-next/mobile-mcp/pull/162)), thanks to [@hiking93](https://github.com/hiking93)
* Docs: Revamp README and add ROADMAP.md ([#378](https://github.com/mobile-next/mobile-mcp/pull/378))
* Chore: Bump mobilewright to 0.0.48 ([#373](https://github.com/mobile-next/mobile-mcp/pull/373))

## [0.0.61](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.61) (2026-07-02)
* Fix: Catch system signals for clean v8 exit ([#366](https://github.com/mobile-next/mobile-mcp/pull/366))
* Fix: Detect go-ios installed via npm (bare semver version) ([#355](https://github.com/mobile-next/mobile-mcp/pull/355)), thanks to [@ravijagga](https://github.com/ravijagga)
* Docs: Added CONTRIBUTING.md ([#365](https://github.com/mobile-next/mobile-mcp/pull/365))
* Chore: Updated hono packages for security ([#367](https://github.com/mobile-next/mobile-mcp/pull/367))

## [0.0.60](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.60) (2026-06-15)
* Chore: Updated mobilewright SDK version ([#361](https://github.com/mobile-next/mobile-mcp/pull/361))

## [0.0.59](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.59) (2026-06-09)
* Chore: Updated hono packages for security ([#349](https://github.com/mobile-next/mobile-mcp/pull/349))
* Chore: Updated mobilewright SDK version ([#350](https://github.com/mobile-next/mobile-mcp/pull/350))

## [0.0.58](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.58) (2026-06-02)
* Fix: Understand getRobot device types and platforms ([#346](https://github.com/mobile-next/mobile-mcp/pull/346))
* Chore: Moved tests from mocha/nyc to playwright to reduce dependency vulnerabilities ([#347](https://github.com/mobile-next/mobile-mcp/pull/347))

## [0.0.57](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.57) (2026-05-28)
* Chore: Update mobilewright to 0.0.41 ([#341](https://github.com/mobile-next/mobile-mcp/pull/341))

## [0.0.56](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.56) (2026-05-17)
* Chore: Update mobilewright to 0.0.38 ([#338](https://github.com/mobile-next/mobile-mcp/pull/338))
* Fix: Restore mcp-publisher functionality ([#337](https://github.com/mobile-next/mobile-mcp/pull/337))

## [0.0.55](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.55) (2026-05-16)
* General: Replace mobilecli with mobilewright SDK ([#334](https://github.com/mobile-next/mobile-mcp/pull/334))
* General: Bump fast-xml-parser to 5.8.0 to fix security vulnerability ([#335](https://github.com/mobile-next/mobile-mcp/pull/335))

## [0.0.54](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.54) (2026-05-04)
* Server: Update mobilecli to 0.3.70
* iOS: Fixed cases where testmanagerd would get Device Kit stuck in a black screen of death
* iOS: Added 'placeholder' to view tree response

## [0.0.53](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.53) (2026-05-01)
* Server: Add `mobile_list_crashes` tool to list crash reports on a device
* Server: Add `mobile_get_crash` tool to retrieve full crash report content
* Server: Upgrade mobilecli from 0.2.0 to 0.3.68
* iOS: Replaced use of WebdriverAgent with iOS Device Kit (open source, apache license)
* CI: Restrict `contents` permission to `read`
* CI: Remove Java setup step from build workflow

## [0.0.52](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.52) (2026-04-13)
* Server: Block cross-origin requests on SSE transport ([#311](https://github.com/mobile-next/mobile-mcp/pull/311))
* Server: Warn when SSE server starts without `MOBILEMCP_AUTH` set ([#311](https://github.com/mobile-next/mobile-mcp/pull/311))
* Server: Reject concurrent SSE connections instead of silently replacing them ([#311](https://github.com/mobile-next/mobile-mcp/pull/311))
* Server: Clear SSE transport on connection close to allow reconnection ([#311](https://github.com/mobile-next/mobile-mcp/pull/311))
* Server: Update mobilecli dependency from @mobilenext/mobilecli to mobilecli 0.2.0 ([#316](https://github.com/mobile-next/mobile-mcp/pull/316))
* CI: Fix script injection by passing `github.ref_name` through env vars ([#314](https://github.com/mobile-next/mobile-mcp/pull/314))
* CI: Use `npm ci` instead of `npm install` for reproducible builds ([#314](https://github.com/mobile-next/mobile-mcp/pull/314))
* CI: Pin mcp-publisher to version 1.5.0 ([#314](https://github.com/mobile-next/mobile-mcp/pull/314))
* CI: Remove `npm update` from tag release to preserve lockfile integrity ([#314](https://github.com/mobile-next/mobile-mcp/pull/314))

## [0.0.51](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.51) (2026-04-03)
* Server: Replace `--port` with `--listen` flag accepting `[host:]port` format, default to localhost ([#306](https://github.com/mobile-next/mobile-mcp/pull/306))
* Server: Add optional Bearer token auth via `MOBILEMCP_AUTH` env variable ([#306](https://github.com/mobile-next/mobile-mcp/pull/306))
* Server: Add `MOBILEMCP_DISABLE_TELEMETRY` env variable to opt out of anonymous telemetry ([#305](https://github.com/mobile-next/mobile-mcp/pull/305))
* Server: Security update for path-to-regexp package ([#307](https://github.com/mobile-next/mobile-mcp/pull/307))

## [0.0.50](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.50) (2026-03-27)
* Server: Restrict open_url tool to http/https schemes unless `MOBILEMCP_ALLOW_UNSAFE_URLS=1` is set ([#299](https://github.com/mobile-next/mobile-mcp/pull/299)) thanks to [@manthanghasadiya](https://github.com/manthanghasadiya) for reporting this.

## [0.0.49](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.49) (2026-03-24)
* Server: Fix path traversal in save screenshot and record video ([#296](https://github.com/mobile-next/mobile-mcp/pull/296)) thanks to [@AbhiTheModder](https://github.com/AbhiTheModder) for reporting this.

## [0.0.48](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.48) (2026-03-20)
* Server: Security updates for fast-xml-parser ([#292](https://github.com/mobile-next/mobile-mcp/pull/292))
* Server: Fix handling errors in getDeviceType to prevent empty device list ([#286](https://github.com/mobile-next/mobile-mcp/pull/286)) thanks to [@ls-andy](https://github.com/ls-andy)

## [0.0.47](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.47) (2026-03-09)
* Server: Use zod coerce to fix number parameter parsing ([#284](https://github.com/mobile-next/mobile-mcp/pull/284))
* Server: Updated packages for security ([#285](https://github.com/mobile-next/mobile-mcp/pull/285))
* iOS: Support locales when launching apps ([#283](https://github.com/mobile-next/mobile-mcp/pull/283))
* Android: Support locales when launching apps ([#283](https://github.com/mobile-next/mobile-mcp/pull/283))

## [0.0.46](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.46) (2026-03-03)
* Server: Improved tool description for listing devices, easier on prompting ([#282](https://github.com/mobile-next/mobile-mcp/pull/282))
* iOS: Added support for screen recording for both real devices and simulators ([#282](https://github.com/mobile-next/mobile-mcp/pull/282))
* Android: Added support for screen recording for both real devices and emulators ([#282](https://github.com/mobile-next/mobile-mcp/pull/282))

## [0.0.45](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.45) (2026-03-02)
* Server: Updated fast-xml-parser package for security ([#281](https://github.com/mobile-next/mobile-mcp/pull/281))
* Server: Fix noParams issue that started annoying Claude Code recently ([#280](https://github.com/mobile-next/mobile-mcp/pull/280))
* Android: Fix shell escaping through launchApp ([#279](https://github.com/mobile-next/mobile-mcp/pull/279)) thanks to [@yuhanghuang](https://github.com/yuhanghuang)
* Android: Escape url when calling openUrl ([#278](https://github.com/mobile-next/mobile-mcp/pull/278)) thanks to [yuhanghuang](https://github.com/yuhanghuang)

## [0.0.44](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.44) (2026-02-25)
* General: Rolling out support for remote devices, allocate Android and iOS devices on Mobile Fleet ([#273](https://github.com/mobile-next/mobile-mcp/pull/273))

## [0.0.43](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.43) (2026-02-24)
* General: Increase buffers used for screenshots, fixes bugs where screenshot was >4MB ([#270](https://github.com/mobile-next/mobile-mcp/pull/270))
* General: Upgraded several npm packages for security ([#272](https://github.com/mobile-next/mobile-mcp/pull/272))

## [0.0.42](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.42) (2026-02-03)
* General: Upgraded mobilecli to 0.0.54, [see changes](https://github.com/mobile-next/mobilecli/releases) ([ba3ec1b](https://github.com/mobile-next/mobile-mcp/commit/ba3ec1b9251487ad8444eb22fa3312c7b79d7787))
* General: Updated fast-xml-parser package for security ([#261](https://github.com/mobile-next/mobile-mcp/pull/261))

## [0.0.41](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.41) (2026-01-27)
* General: upgraded mobilecli to 0.0.52, [see changes](https://github.com/mobile-next/mobilecli/releases) ([d7e25f3](https://github.com/mobile-next/mobile-mcp/commit/d7e25f3543e87a436572c29f2b1766bd276a4d68))
* Android: fix: include elements with resource-id or checkable attributes ([#254](https://github.com/mobile-next/mobile-mcp/pull/254)) by [@singhsume123](https://github.com/singhsume123)

## [0.0.40](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.40) (2026-01-15)
* Server: bump @modelcontextprotocol/sdk from 1.24.2 to 1.25.2 for security ([#252](https://github.com/mobile-next/mobile-mcp/pull/252))

## [0.0.39](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.39) (2026-01-01)
* Server: added tool annotations for improved LLM tool understanding ([#246](https://github.com/mobile-next/mobile-mcp/pull/246))
* iOS: added 'duration' parameter to longpress for custom press durations ([#247](https://github.com/mobile-next/mobile-mcp/pull/247))
* Android: added 'duration' parameter to longpress for custom press durations ([#247](https://github.com/mobile-next/mobile-mcp/pull/247))

## [0.0.38](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.38) (2025-12-09)
* iOS: migrated iPhone Simulator calls to use mobilecli binary for improved performance ([#241](https://github.com/mobile-next/mobile-mcp/pull/241))
* iOS: automatically downloading and installing Webdriver Agent on simulator, get started in iOS development in seconds ([#241](https://github.com/mobile-next/mobile-mcp/pull/241))

## [0.0.37](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.37) (2025-12-08)
* Server: migrated to new mcp sdk tool registration API ([#239](https://github.com/mobile-next/mobile-mcp/pull/239))
* Server: updated to @modelcontextprotocol/sdk 1.24.2 and other dependencies for security ([#239](https://github.com/mobile-next/mobile-mcp/pull/239))

## [0.0.36](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.36) (2025-11-19)
* Server: upgraded libraries (glob, js-yaml) and mobilecli ([#234](https://github.com/mobile-next/mobile-mcp/pull/234))

## [0.0.35](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.35) (2025-11-14)
* Server: added list of available MCP tools to README for better discoverability ([043cf3d](https://github.com/mobile-next/mobile-mcp/commit/043cf3d))
* Android: fixed adb path resolution on Windows by always using .exe extension ([178b2fb](https://github.com/mobile-next/mobile-mcp/commit/178b2fb)) by [@mattheww-skyward](https://github.com/mattheww-skyward)

## [0.0.34](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.34) (2025-11-01)
* Server: dry-run release for benchmarking how mobilecli detects devices ([#226](https://github.com/mobile-next/mobile-mcp/pull/226))

## [0.0.33](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.33) (2025-10-20)
* Server: added debug information for understanding screenshot issues on old devices ([#213](https://github.com/mobile-next/mobile-mcp/pull/213))

## [0.0.32](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.32) (2025-10-08)
* Server: fixed wrong separator when listing iOS simulators ([#208](https://github.com/mobile-next/mobile-mcp/pull/208))
* iOS: double tap at screen location ([#207](https://github.com/mobile-next/mobile-mcp/pull/207))
* Android: reduce stdout pollution by adb shell monkey ([#211](https://github.com/mobile-next/mobile-mcp/pull/211))
* Android: fix mobile_take_screenshot on very old android devices ([#204](https://github.com/mobile-next/mobile-mcp/pull/204)) by [@boulaycote](https://github.com/boulaycote)
* Android: double tap at screen location ([#194](https://github.com/mobile-next/mobile-mcp/pull/194)) by [@SakshamSahgal](https://github.com/SakshamSahgal)

## [0.0.31](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.31) (2025-10-07)
* Server: resolve mobilecli libc issues on very old linux distros ([#206](https://github.com/mobile-next/mobile-mcp/pull/206))
* Server: identify mcp-client for compatiblity patches ([#205](https://github.com/mobile-next/mobile-mcp/pull/205))

## [0.0.30](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.30) (2025-10-06)
* Server: introduction of mobilecli tool, will replace imagemagick, sips, go-ios and adb in the future ([#196](https://github.com/mobile-next/mobile-mcp/pull/196))
* iOS: app installation and uninstallation ([#202](https://github.com/mobile-next/mobile-mcp/pull/202))
* Android: app installation and uninstallation ([#202](https://github.com/mobile-next/mobile-mcp/pull/202))

## [0.0.29](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.29) (2025-09-26)
* Server: bumped mcp sdk to latest version ([#199](https://github.com/mobile-next/mobile-mcp/pull/199))
* Server: locked production npm packages to specific version ([#199](https://github.com/mobile-next/mobile-mcp/pull/199))
* Server: renamed tool 'swipe_on_screen' to 'mobile_swipe_on_screen' ([#197](https://github.com/mobile-next/mobile-mcp/pull/197))

## [0.0.28](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.28) (2025-09-15)
* Server: added 'device' parameter to all tools ([#181](https://github.com/mobile-next/mobile-mcp/pull/181))
* Server: enable agents to access multiple devices at once (eg, 'explain what's on screen on all devices connected')
  ([#181](https://github.com/mobile-next/mobile-mcp/pull/181))

## [0.0.27](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.27) (2025-09-10)
* Server: use 'sips' image scaling on mac if found, removes requirement to install ImageMagick for image scaling ([#188](https://github.com/mobile-next/mobile-mcp/pull/188))

## [0.0.26](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.26) (2025-09-09)
* Server: support listing of mobile-mcp in github's mcp registry ([e96404e](https://github.com/mobile-next/mobile-mcp/commit/e96404e0e513e48ebcfe7956800203cc0f363526))

## [0.0.25](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.25) (2025-09-08)
* Server: install mobile-mcp in vscode with a single-click in README ([#173](https://github.com/mobile-next/mobile-mcp/pull/173))
* Android: try finding 'adb' under $HOME/Library/Android if $ANDROID_HOME is not defined ([#183](https://github.com/mobile-next/mobile-mcp/pull/183))
* Android: better escaping of text input, for improved security ([#182](https://github.com/mobile-next/mobile-mcp/pull/183))

## [0.0.24](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.24) (2025-08-24)
* iOS: new tool for long press ([#143](https://github.com/mobile-next/mobile-mcp/pull/143))
* Android: new tool for long press ([#143](https://github.com/mobile-next/mobile-mcp/pull/143))
* Android: fixed screenshot from devices with multiple devices (foldables) again ([#171](https://github.com/mobile-next/mobile-mcp/pull/171))

## [0.0.23](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.23) (2025-07-31)
* Android: fixed a bug where devices with multiple screens (such as foldables) failed to take and save screenshot ([#159](https://github.com/mobile-next/mobile-mcp/pull/159))

## [0.0.22](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.22) (2025-07-17)
* iOS: fixed detection of go-ios installation ([#132](https://github.com/mobile-next/mobile-mcp/pull/132) by [@codeaholicguy](https://github.com/codeaholicguy)

## [0.0.21](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.21) (2025-06-27)
* Server: use node: prefixed modules (like node:fs) ([449c498](https://github.com/mobile-next/mobile-mcp/commit/449c498e6e9a3e68aab55ea82f15c296171fc05e))
* iOS: automatically start WebDriverAgent on simulator if already installed ([#126](https://github.com/mobile-next/mobile-mcp/pull/126))
* Android: fixed detection of com.mobilenext.devicekit when running mcp on windows ([c11c642](https://github.com/mobile-next/mobile-mcp/commit/c11c6427c71cb7cef6ce87005047df977f6bea8a))

## [0.0.20](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.20) (2025-06-23)
* Server: new tool `save_screenshot` which saves the screenshot to disk, to be used by other mcp servers ([#112](https://github.com/mobile-next/mobile-mcp/pull/112))
* Server: new tool `use_default_device` which picks the only device that is connected, to speed up use ([#112](https://github.com/mobile-next/mobile-mcp/pull/112))
* iOS: Use wda to grab screenshots for both real devices and simulators ([#115](https://github.com/mobile-next/mobile-mcp/pull/115))
* Android: Support for utf-8 text in sendKeys, see [wiki page]() for getting started ([#117](https://github.com/mobile-next/mobile-mcp/pull/117))

## [0.0.19](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.19) (2025-06-16)
* Server: Fixed support for Windsurf, where some tools caused a -32602 error ([#101](https://github.com/mobile-next/mobile-mcp/pull/101)) by [@amebahead](https://github.com/amebahead)
* iOS: Support for swipe left and right. Support x,y,direction,duration for custom swipes ([#92](https://github.com/mobile-next/mobile-mcp/pull/92/)) by [@benlmyers](https://github.com/benlmyers)
* Android: Support for swipe left and right. Support x,y,direction,duration for custom swipes ([#92](https://github.com/mobile-next/mobile-mcp/pull/92/)) by [@benlmyers](https://github.com/benlmyers)
* Android: Fix for get elements on screen, where uiautomator prints out warnings before the actual xml ([#86](https://github.com/mobile-next/mobile-mcp/pull/86)) by [@wenerme](https://github.com/wenerme)

## [0.0.18](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.18) (2025-06-12)
* Server: New support for SSE (Server-Sent-Events) transport, [see wiki for more information](https://github.com/mobile-next/mobile-mcp/wiki/Using-SSE-Transport) ([1b70d40](https://github.com/mobile-next/mobile-mcp/commit/1b70d403cd562a97a0723464f2b286f2fd6eee0a))
* iOS: Using plutil for `simctl listapps` parsing, might probably fix some parsing issues ([cfba3aa](https://github.com/mobile-next/mobile-mcp/commit/cfba3aaac5beb66d08d1138fe42c924309ede303))
* Other: We have a new Slack server, join us at http://mobilenexthq.com/join-slack

## [0.0.17](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.17) (2025-05-16)
* iOS: Fixed parsing of simctl listapps where CFBundleDisplayName contains non-alphanumerical characters ([#59](https://github.com/mobile-next/mobile-mcp/issues/59)) ([bf19771d](https://github.com/mobile-next/mobile-mcp/pull/63/commits/bf19771dcd49444ba4841ec649e3a72a03b54c74))

## [0.0.16](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.16) (2025-05-10)
* Server: Detect if there is a new version of the mcp and notify user ([14b015f](https://github.com/mobile-next/mobile-mcp/commit/14b015f29ab47aa1f3ae122a670a58eb7ef51fd8))
* Server: Instead of returning x,y for tap, return [top,left,width,height] of elements on screen ([3169d2f](https://github.com/mobile-next/mobile-mcp/commit/3169d2f46f0c789e4c3188e137ac645d6f6eb27c))
* iOS: Fixed coordinates location for iOS with retina display after image scaledown ([3169d2f](https://github.com/mobile-next/mobile-mcp/commit/3169d2f46f0c789e4c3188e137ac645d6f6eb27c))
* iOS: Added detection of StaticText and Image in mobile_list_elements_on_screen ([debe75b](https://github.com/mobile-next/mobile-mcp/commit/debe75b5c8afcafcef8328201e9886bffdd1f128))

## [0.0.15](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.15) (2025-05-04)
* Android: Fixed broken Android screenshots on Windows because of crlf ([#53](https://github.com/mobile-next/mobile-mcp/pull/53/files) by [@hanyuan97](https://github.com/hanyuan97))

## [0.0.14](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.14) (2025-05-02)
* Server: Fix a bug where xcrun was required, now works on Linux as well ([7fddba7](https://github.com/mobile-next/mobile-mcp/commit/7fddba71af51690cfa76f81154f72c3120ab7f07))
* Server: Removed dependency on sharp which was causing issues during installation, now ImageMagick is an optional dependency
* Android: Try uiautomator-dump multiple times, in case ui hierarchy is not stable
* Android: Return more information about elements on screen for better element detection
* Android: Support for Android TV using dpad for navigation ([399443d](https://github.com/mobile-next/mobile-mcp/commit/399443d519284a54b670a1598689a73d178db2ec) by [@surajsau](https://github.com/surajsau))

## [0.0.13](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.13) (2025-04-17)
* Server: Fix a bug where 'adb' is required to even work with iOS-only ([#30](https://github.com/mobile-next/mobile-mcp/issues/30)) ([867f662](https://github.com/mobile-next/mobile-mcp/pull/35/commits/867f662ac2edc68d542519bd72d1762d3dbca18d))
* iOS: Support for orientation changes ([844dc0e](https://github.com/mobile-next/mobile-mcp/pull/28/commits/844dc0eb953169871b4cdd2a57735bf50abe721a))
* Android: Support for orientation changes (eg 'change device to landscape') ([844dc0e](https://github.com/mobile-next/mobile-mcp/pull/28/commits/844dc0eb953169871b4cdd2a57735bf50abe721a))
* Android: Improve element detection by using element name if label not found ([8e8aadf](https://github.com/mobile-next/mobile-mcp/pull/33/commits/8e8aadfd7f300ff5b7f0a7857a99d1103cd9e941) by [@tomoya0x00](https://github.com/tomoya0x00))

## [0.0.12](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.12) (2025-04-12)
* Server: If hitting an error with tunnel, forward proxy, wda, descriptive error and link to documentation will be returned
* iOS: go-ios path can be set in env GO_IOS_PATH
* iOS: Support go-ios that was built locally (no version)
* iOS: Return bundle display name for apps for better app launch
* iOS: Fixed finding element coordinates on retina displays
* iOS: Saving temporary screenshots onto temporary directory ([#19](https://github.com/mobile-next/mobile-mcp/issues/19))
* iOS: Find elements better by removing off-screen and hidden elements
* Android: Support for 'adb' under ANDROID_HOME
* Android: Find elements better using accessibility hints and class names

## [0.0.11](https://github.com/mobile-next/mobile-mcp/releases/tag/0.0.11) (2025-04-06)
* Server: Support submit after sending text (\n)
* Server: Added support for multiple devices at the same time
* iOS: Support for iOS physical devices using go-ios ([see wiki](https://github.com/mobile-next/mobile-mcp/wiki/Getting-Started-with-iOS-Physical-Device))
* iOS: Added support for icons, search fields, and switches when getting elements on screen
