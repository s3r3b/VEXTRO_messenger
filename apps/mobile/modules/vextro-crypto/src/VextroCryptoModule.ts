import { NativeModule, requireNativeModule } from 'expo';

/**
 * Native Rust cryptography facade. Android only for now; the web client
 * will use the same Rust crate compiled to WebAssembly.
 * Every method resolves with a JSON string produced by the Rust facade
 * and rejects when the native call fails (fail closed, no JS fallback).
 */
declare class VextroCryptoModule extends NativeModule<{}> {
  createPrekeyBundle(opkCount: number): Promise<string>;
  initOutboundSession(bundleJson: string, identitySecret: string): Promise<string>;
  initInboundSession(initialMessageJson: string, keysJson: string): Promise<string>;
  encryptMessage(sessionStateJson: string, plaintext: string): Promise<string>;
  decryptMessage(sessionStateJson: string, payloadJson: string): Promise<string>;
  /** Returns the base64 Ed25519 signature of message under the identity secret. */
  sign(message: string, identitySecret: string): Promise<string>;
}

export default requireNativeModule<VextroCryptoModule>('VextroCrypto');
