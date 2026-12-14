package expo.modules.fourscanpdf

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import kotlin.math.roundToInt

class PdfFailedException(message: String, cause: Throwable?) :
  CodedException("ERR_PDF_FAILED", message, cause)

/**
 * In-app preview of a downloaded scan: reads page sizes and renders single pages to JPEG
 * files with Android's built-in PdfRenderer (no extra library).
 */
class FourScanPdfModule : Module() {
  // PdfRenderer allows one open page at a time; calls are serialised.
  private val lock = Any()

  override fun definition() = ModuleDefinition {
    Name("FourScanPdf")

    /** Page sizes in PDF points, in page order. */
    AsyncFunction("pageSizes") { uri: String ->
      withRenderer(uri) { renderer ->
        (0 until renderer.pageCount).map { i ->
          val page = renderer.openPage(i)
          try {
            mapOf("width" to page.width, "height" to page.height)
          } finally {
            page.close()
          }
        }
      }
    }

    /** Size of an image as it is displayed (after its EXIF rotation). */
    AsyncFunction("imageSize") { uri: String ->
      val path = pathOf(uri)
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(path, options)
      if (options.outWidth <= 0) throw PdfFailedException("Could not read the page image.", null)
      val sideways = exifRotation(path) % 180 != 0
      mapOf(
        "width" to if (sideways) options.outHeight else options.outWidth,
        "height" to if (sideways) options.outWidth else options.outHeight
      )
    }

    /**
     * Draws highlighter strokes on a page image and saves it as a new JPEG (without EXIF data).
     * Each stroke: { color: "#RRGGBB", width: px, points: [x0, y0, x1, y1, …] } in pixels of
     * the upright image.
     */
    AsyncFunction("drawHighlights") { uri: String, outUri: String, strokes: List<Map<String, Any?>>, quality: Int ->
      val bitmap = loadUpright(pathOf(uri))
      try {
        val canvas = Canvas(bitmap)
        for (stroke in strokes) {
          val points = (stroke["points"] as? List<*>)?.map { number(it) } ?: continue
          if (points.size < 2) continue
          val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            strokeWidth = number(stroke["width"])
            color = Color.parseColor(stroke["color"] as? String ?: "#FFF176")
            xfermode = MULTIPLY
          }
          val path = Path().apply {
            moveTo(points[0], points[1])
            if (points.size < 4) lineTo(points[0] + 0.1f, points[1]) // a dot
            var i = 2
            while (i + 1 < points.size) {
              lineTo(points[i], points[i + 1])
              i += 2
            }
          }
          canvas.drawPath(path, paint)
        }
        val out = File(pathOf(outUri))
        out.parentFile?.mkdirs()
        FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(50, 100), it) }
        mapOf("uri" to Uri.fromFile(out).toString(), "width" to bitmap.width, "height" to bitmap.height)
      } finally {
        bitmap.recycle()
      }
    }

    /** Renders page `index` at `width` pixels (white background) and writes a JPEG to `outUri`. */
    AsyncFunction("renderPage") { uri: String, index: Int, width: Int, outUri: String ->
      withRenderer(uri) { renderer ->
        if (index < 0 || index >= renderer.pageCount) {
          throw PdfFailedException("Page ${index + 1} does not exist.", null)
        }
        val page = renderer.openPage(index)
        try {
          val w = width.coerceIn(1, MAX_PIXELS)
          val h = (page.height.toDouble() * w / page.width).roundToInt().coerceIn(1, MAX_PIXELS * 2)
          val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
          try {
            bitmap.eraseColor(Color.WHITE)
            val matrix = Matrix().apply { setScale(w.toFloat() / page.width, h.toFloat() / page.height) }
            page.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            val out = File(pathOf(outUri))
            out.parentFile?.mkdirs()
            FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
            mapOf("uri" to Uri.fromFile(out).toString(), "width" to w, "height" to h)
          } finally {
            bitmap.recycle()
          }
        } finally {
          page.close()
        }
      }
    }
  }

  /** EXIF rotation of a JPEG in degrees (0 when there is none), as image viewers apply it. */
  private fun exifRotation(path: String): Int = try {
    when (ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90
      ExifInterface.ORIENTATION_ROTATE_180 -> 180
      ExifInterface.ORIENTATION_ROTATE_270 -> 270
      else -> 0
    }
  } catch (e: Exception) {
    0
  }

  /** The page image upright (EXIF rotation applied) and mutable, so strokes can be drawn on it. */
  private fun loadUpright(path: String): Bitmap {
    val options = BitmapFactory.Options().apply {
      inMutable = true
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = BitmapFactory.decodeFile(path, options)
      ?: throw PdfFailedException("Could not read the page image.", null)
    val rotation = exifRotation(path)
    if (rotation == 0) return decoded
    val matrix = Matrix().apply { postRotate(rotation.toFloat()) }
    val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
    decoded.recycle()
    return if (rotated.isMutable) rotated else rotated.copy(Bitmap.Config.ARGB_8888, true).also { rotated.recycle() }
  }

  private fun number(value: Any?): Float =
    (value as? Number)?.toFloat() ?: throw PdfFailedException("Bad highlight data.", null)

  private fun pathOf(uri: String): String =
    (if (uri.startsWith("file:")) Uri.parse(uri).path else uri)
      ?: throw PdfFailedException("Not a local file: $uri", null)

  private fun <T> withRenderer(uri: String, block: (PdfRenderer) -> T): T = synchronized(lock) {
    try {
      ParcelFileDescriptor.open(File(pathOf(uri)), ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
        val renderer = PdfRenderer(fd)
        try {
          block(renderer)
        } finally {
          renderer.close()
        }
      }
    } catch (e: CodedException) {
      throw e
    } catch (e: SecurityException) {
      throw PdfFailedException("This PDF is password protected.", e)
    } catch (e: Exception) {
      throw PdfFailedException("Could not open this PDF: ${e.message}", e)
    }
  }

  companion object {
    /** Highlighter ink is multiplied onto the page, so the text underneath stays black. */
    private val MULTIPLY = PorterDuffXfermode(PorterDuff.Mode.MULTIPLY)

    private const val MAX_PIXELS = 2048
  }
}
