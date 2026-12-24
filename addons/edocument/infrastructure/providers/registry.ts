/** Bağlı entegratörler. Yeni entegratör: portu uygulayan adaptörü bu listeye ekleyin. */
import type { EDocumentProvider } from '../../application/ports/provider.ts'
import { testProvider } from './test-provider.ts'

export const PROVIDERS: readonly EDocumentProvider[] = [testProvider]
