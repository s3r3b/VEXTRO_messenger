package com.vextro.messenger

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo module exposing the Rust cryptography facade (packages/crypto-rs)
 * to React Native. The native methods below are implemented in Rust and
 * exported with JNI names matching this class, e.g.
 * Java_com_vextro_messenger_VextroCryptoModule_nativeCreatePrekeyBundle.
 *
 * Fail-closed by design: if the native library is missing, loading this
 * class throws instead of falling back to JavaScript cryptography.
 */
class VextroCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VextroCrypto")

    AsyncFunction("createPrekeyBundle") { opkCount: Int ->
      requireResult(nativeCreatePrekeyBundle(opkCount), "createPrekeyBundle")
    }

    AsyncFunction("initOutboundSession") { bundleJson: String, identitySecret: String ->
      requireResult(nativeInitOutboundSession(bundleJson, identitySecret), "initOutboundSession")
    }

    AsyncFunction("initInboundSession") { initialMessageJson: String, keysJson: String ->
      requireResult(nativeInitInboundSession(initialMessageJson, keysJson), "initInboundSession")
    }

    AsyncFunction("encryptMessage") { sessionStateJson: String, plaintext: String ->
      requireResult(nativeEncryptMessage(sessionStateJson, plaintext), "encryptMessage")
    }

    AsyncFunction("decryptMessage") { sessionStateJson: String, payloadJson: String ->
      requireResult(nativeDecryptMessage(sessionStateJson, payloadJson), "decryptMessage")
    }

    AsyncFunction("sign") { message: String, identitySecret: String ->
      requireResult(nativeSign(message, identitySecret), "sign")
    }
  }

  private fun requireResult(result: String?, operation: String): String {
    return result ?: throw IllegalStateException(
      "VextroCrypto.$operation failed in the native Rust facade"
    )
  }

  private external fun nativeCreatePrekeyBundle(opkCount: Int): String?
  private external fun nativeInitOutboundSession(bundleJson: String, identitySecret: String): String?
  private external fun nativeInitInboundSession(initialMessageJson: String, keysJson: String): String?
  private external fun nativeEncryptMessage(sessionStateJson: String, plaintext: String): String?
  private external fun nativeDecryptMessage(sessionStateJson: String, payloadJson: String): String?
  private external fun nativeSign(message: String, identitySecret: String): String?

  companion object {
    init {
      System.loadLibrary("vextro_crypto_rs")
    }
  }
}
