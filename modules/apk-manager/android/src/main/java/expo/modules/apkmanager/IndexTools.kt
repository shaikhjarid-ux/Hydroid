package expo.modules.apkmanager

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.util.jar.JarFile

/** Plain JVM code (no Android imports): signature checks and index splitting. */
object IndexTools {
  fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }

  fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(1 shl 16)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        digest.update(buffer, 0, read)
      }
    }
    return hex(digest.digest())
  }

  /** Returns (entry text, signer certificate SHA-256). Throws if unsigned or tampered with. */
  fun readSignedJar(file: File, entryName: String): Pair<String, String> {
    JarFile(file, true).use { jar ->
      val entry = jar.getJarEntry(entryName) ?: throw SecurityException("$entryName is missing")
      // Signers are only known after the entry has been read to the end.
      val content = jar.getInputStream(entry).use { it.readBytes() }
      val signer = entry.codeSigners?.firstOrNull() ?: throw SecurityException("$entryName is not signed")
      val certificate = signer.signerCertPath.certificates.first()
      val fingerprint = hex(MessageDigest.getInstance("SHA-256").digest(certificate.encoded))
      return String(content, Charsets.UTF_8) to fingerprint
    }
  }

  /**
   * Splits the "packages" object of an index-v2 file into files of [perPart] lines, one
   * {"id":..,"pkg":..} per line, so JavaScript never has to parse the whole index at once.
   */
  fun splitIndex(index: File, outDir: File, expectedSha256: String, perPart: Int = 150): List<String> {
    if (!sha256(index).equals(expectedSha256, ignoreCase = true)) {
      throw SecurityException("Index checksum does not match the signed entry")
    }
    val parts = mutableListOf<String>()
    var lines = ByteArrayOutputStream()
    var count = 0

    fun flush() {
      if (count == 0) return
      val part = File(outDir, "part-${parts.size}.ndjson")
      part.writeBytes(lines.toByteArray())
      parts.add(part.absolutePath)
      lines = ByteArrayOutputStream()
      count = 0
    }

    BufferedInputStream(index.inputStream(), 1 shl 16).use { input ->
      var depth = 0
      var insidePackages = false
      var lastString = ""
      var key: String? = null
      while (true) {
        val c = input.read()
        if (c < 0) break
        when (c.toChar()) {
          '"' -> {
            val raw = readString(input)
            if (depth == 1 || (insidePackages && depth == 2)) lastString = raw
          }
          ':' -> if (depth == 1 || (insidePackages && depth == 2)) key = lastString
          '{', '[' -> {
            if (insidePackages && depth == 2) {
              lines.write("{\"id\":\"$key\",\"pkg\":".toByteArray())
              copyValue(input, c, lines)
              lines.write("}\n".toByteArray())
              if (++count >= perPart) flush()
            } else {
              depth++
              if (depth == 2 && key == "packages") insidePackages = true
            }
          }
          '}', ']' -> {
            depth--
            if (depth < 2) insidePackages = false
          }
        }
      }
    }
    flush()
    return parts
  }

  /** Reads the rest of a string, returning it still escaped. */
  private fun readString(input: InputStream): String {
    val out = ByteArrayOutputStream()
    var escaped = false
    while (true) {
      val c = input.read()
      if (c < 0) break
      if (!escaped && c == '"'.code) break
      escaped = !escaped && c == '\\'.code
      out.write(c)
    }
    return String(out.toByteArray(), Charsets.UTF_8)
  }

  /** Copies one balanced object or array, dropping line breaks between tokens. */
  private fun copyValue(input: InputStream, first: Int, out: ByteArrayOutputStream) {
    out.write(first)
    var depth = 1
    var inString = false
    var escaped = false
    while (depth > 0) {
      val c = input.read()
      if (c < 0) throw IllegalStateException("Index is truncated")
      if (inString) {
        if (!escaped && c == '"'.code) inString = false
        escaped = !escaped && c == '\\'.code
      } else {
        when (c) {
          '"'.code -> inString = true
          '{'.code, '['.code -> depth++
          '}'.code, ']'.code -> depth--
          '\n'.code, '\r'.code -> continue
        }
      }
      out.write(c)
    }
  }
}
