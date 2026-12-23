// scripts/net-blackhole.mjs — 运行时网络黑洞挂钩（通过 node --import 加载）。
// 任何尝试发起 HTTP/HTTPS/TCP/UDP/DNS/fetch 的调用都将立即抛出 EOFFLINE_VIOLATION。

import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import dgram from 'node:dgram'
import dns from 'node:dns'

/**
 * @param {string} api
 * @returns {any}
 */
function deny(api) {
  return () => {
    const err = /** @type {Error & { code: string }} */ (new Error(`EOFFLINE_VIOLATION: outbound network call blocked (${api})`))
    err.code = 'EOFFLINE_VIOLATION'
    throw err
  }
}

http.request = deny('http.request')
http.get = deny('http.get')
https.request = deny('https.request')
https.get = deny('https.get')
net.connect = deny('net.connect')
net.createConnection = deny('net.createConnection')
tls.connect = deny('tls.connect')
dgram.createSocket = deny('dgram.createSocket')
dns.lookup = deny('dns.lookup')
dns.resolve = deny('dns.resolve')

if (typeof globalThis.fetch === 'function') {
  globalThis.fetch = deny('globalThis.fetch')
}
