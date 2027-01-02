export interface ListenAddress {
	host: string;
	port: number;
}

export const parseListenAddress = (raw: string): ListenAddress | null => {
	const listen = raw.trim();
	if (!listen) {
		return null;
	}

	let host = "localhost";
	let rawPort: string;

	if (listen.startsWith("[")) {
		const closingBracket = listen.indexOf("]");
		if (closingBracket <= 1 || listen[closingBracket + 1] !== ":") {
			return null;
		}
		host = listen.substring(1, closingBracket);
		rawPort = listen.substring(closingBracket + 2);
	} else {
		const firstColon = listen.indexOf(":");
		const lastColon = listen.lastIndexOf(":");
		if (firstColon !== lastColon) {
			// Unbracketed IPv6 address is ambiguous with host:port syntax.
			return null;
		}
		if (lastColon === 0) {
			return null;
		}
		if (lastColon > 0) {
			host = listen.substring(0, lastColon);
			rawPort = listen.substring(lastColon + 1);
		} else {
			rawPort = listen;
		}
	}

	if (!host || !/^\d+$/.test(rawPort)) {
		return null;
	}

	const port = Number(rawPort);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		return null;
	}

	return { host, port };
};

export const formatListenHost = (host: string): string => (
	host.includes(":") ? `[${host}]` : host
);
