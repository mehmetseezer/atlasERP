import { ValidationError, __ } from '@atlas/kernel'

/** Resim alanlarının kabul ettiği dosyalar (ürün görseli, profil resmi) */
const IMAGE_NAME = /\.(png|jpe?g|webp|gif)$/i
/** Bundan büyük resim açılmaz: küçük bir dosya belleği dolduracak kadar büyük bir resme açılabilir. */
const MAX_PIXELS = 100_000_000
const MAX_EDGE = 2048
const THUMBNAIL_EDGE = 320
/** Belgeye basılan resim: antetteki yerinde 300 dpi'nin üstünde kalır, her PDF'e gömüldüğü için küçük tutulur. */
const PRINT_EDGE = 1000

// Yerel kütüphane yalnızca resim işlenirken yüklenir; resim işlemeyen süreç (konsol, worker) beklemez.
const open = async (data: Uint8Array) => (await import('sharp')).default(data, { limitInputPixels: MAX_PIXELS }).autoOrient()

export interface PreparedImage {
  readonly name: string
  readonly data: Uint8Array
}

/**
 * Yüklenen resmi saklanacak hâline getirir: yönünü düzeltir, uzun kenarını 2048 piksele indirir ve çekim yeri gibi üst
 * verileri atar. `square` ortadan kare keser. `print` belgeye basılacak resimdir: 1000 piksele iner, WEBP de PNG olur. GIF'in ilk karesi PNG olur. Resim olarak açılamayan dosya reddedilir.
 */
export async function prepareImage(input: PreparedImage, options: { readonly square?: boolean; readonly print?: boolean } = {}): Promise<PreparedImage> {
  if (!IMAGE_NAME.test(input.name)) throw new ValidationError(__('PNG, JPG, WEBP ya da GIF olmalı'))
  try {
    const image = await open(input.data)
    const { format } = await image.metadata()
    if (options.square) image.resize({ width: 512, height: 512, fit: 'cover' })
    else image.resize({ width: options.print ? PRINT_EDGE : MAX_EDGE, height: options.print ? PRINT_EDGE : MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    const [extension, output] =
      format === 'jpeg' ? ['jpg', image.jpeg({ quality: 85 })] as const
      : format === 'webp' && !options.print ? ['webp', image.webp({ quality: 85 })] as const
      : ['png', image.png()] as const
    return { name: input.name.replace(IMAGE_NAME, `.${extension}`), data: await output.toBuffer() }
  } catch {
    throw new ValidationError(__('Resim açılamadı; dosya bozuk ya da çok büyük olabilir.'))
  }
}

/** Listelerde ve panellerde gösterilen küçük resim (WEBP). */
export async function thumbnailOf(data: Uint8Array): Promise<Buffer> {
  return (await open(data)).resize({ width: THUMBNAIL_EDGE, height: THUMBNAIL_EDGE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
}
