#!/usr/bin/env node
import { runCli } from "./cli";
import { mobileMcpIdentity } from "./server";

runCli(mobileMcpIdentity).then();
