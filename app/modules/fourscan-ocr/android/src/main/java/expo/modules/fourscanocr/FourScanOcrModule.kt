package expo.modules.fourscanocr

import android.content.Context
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OcrFailedException(message: String, cause: Throwable?) :
  CodedException("ERR_OCR_FAILED", message, cause)

/**
 * On-device text recognition (architecture §6): returns lines and words with pixel boxes,
 * which the JavaScript PDF writer turns into the invisible, searchable text layer.
 *
 * The recogniser comes from Google Play services, which downloads its model once. The module
 * asks for that download when the app starts; a scan made before it finishes waits for it
 * (up to [MODEL_WAIT_MS]) instead of being saved without a text layer.
 */
class FourScanOcrModule : Module() {
  private var recognizer: TextRecognizer? = null
  private val main = Handler(Looper.getMainLooper())

  private fun client(): TextRecognizer =
    recognizer ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { recognizer = it }

  /** Asks Play services to download the text recognition model now (no-op if present). */
  private fun requestModel(context: Context) {
    val request = ModuleInstallRequest.newBuilder().addApi(client()).build()
    ModuleInstall.getClient(context).installModules(request)
  }

  private fun recognizeWhenReady(
    image: InputImage,
    context: Context,
    promise: Promise,
    startedAt: Long = System.currentTimeMillis(),
  ) {
    client().process(image)
      .addOnSuccessListener { text -> promise.resolve(toResult(text, image.width, image.height)) }
      .addOnFailureListener { e ->
        val modelMissing = e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE
        if (modelMissing && System.currentTimeMillis() - startedAt < MODEL_WAIT_MS) {
          requestModel(context)
          main.postDelayed({ recognizeWhenReady(image, context, promise, startedAt) }, RETRY_MS)
        } else {
          promise.reject(OcrFailedException(e.message ?: "Text recognition failed.", e))
        }
      }
  }

  override fun definition() = ModuleDefinition {
    Name("FourScanOcr")

    OnCreate {
      appContext.reactContext?.let { context -> runCatching { requestModel(context) } }
    }

    OnDestroy {
      recognizer?.close()
      recognizer = null
    }

    AsyncFunction("recognize") { uri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject(OcrFailedException("The app is not ready.", null))
        return@AsyncFunction
      }
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject(OcrFailedException("Could not read the image: ${e.message}", e))
        return@AsyncFunction
      }
      recognizeWhenReady(image, context, promise)
    }
  }

  private companion object {
    const val MODEL_WAIT_MS = 60_000L
    const val RETRY_MS = 2_000L
  }

  private fun box(r: Rect?): List<Int>? = r?.let { listOf(it.left, it.top, it.width(), it.height()) }

  private fun toResult(text: Text, width: Int, height: Int): Map<String, Any?> = mapOf(
    "width" to width,
    "height" to height,
    "text" to text.text,
    "lines" to text.textBlocks.flatMap { block ->
      block.lines.map { line ->
        mapOf(
          "text" to line.text,
          "box" to box(line.boundingBox),
          "angle" to line.angle.toDouble(),
          "confidence" to line.confidence.toDouble(),
          "words" to line.elements.map { el -> mapOf("text" to el.text, "box" to box(el.boundingBox)) },
        )
      }
    },
  )
}
