import db from '@adonisjs/lucid/services/db'
import Partner from '../models/partner.ts'
import PartnerAddress, { type AddressType } from '../models/partner_address.ts'

export class CircularHierarchyError extends Error {
  constructor(
    message: string = 'Döngüsel cari hiyerarşisi tespit edildi: Cari kendi alt carisinin altına taşınamaz.'
  ) {
    super(message)
    this.name = 'CircularHierarchyError'
  }
}

export interface CreatePartnerDto {
  name: string
  isCompany?: boolean
  parentId?: number | null
  type?: 'contact' | 'invoice' | 'delivery' | 'other'
  email?: string | null
  phone?: string | null
  website?: string | null
  vat?: string | null
  isCustomer?: boolean
  isSupplier?: boolean
  useCreditLimit?: boolean
  creditLimit?: number
  companyId?: number | null
  address?: {
    type?: AddressType
    title?: string
    addressLine1: string
    addressLine2?: string
    city?: string
    district?: string
    postalCode?: string
    countryId?: number | null
  }
}

export class PartnerService {
  /**
   * Check if setting newParentId creates a circular dependency
   */
  async validateParentHierarchy(partnerId: number, newParentId: number | null): Promise<void> {
    if (!newParentId) return
    if (partnerId === newParentId) {
      throw new CircularHierarchyError('Cari kendi kendisinin üst carisi (parent) olamaz.')
    }

    let currentParentId: number | null = newParentId
    const visited = new Set<number>([partnerId])

    while (currentParentId) {
      if (visited.has(currentParentId)) {
        throw new CircularHierarchyError('Döngüsel cari hiyerarşisi tespit edildi.')
      }
      visited.add(currentParentId)

      const parent: Partner | null = await Partner.find(currentParentId)
      if (!parent || !parent.parentId) {
        break
      }
      currentParentId = parent.parentId
    }
  }

  /**
   * Update parent of a partner with cycle prevention
   */
  async setParent(partnerId: number, newParentId: number | null): Promise<Partner> {
    await this.validateParentHierarchy(partnerId, newParentId)
    const partner = await Partner.findOrFail(partnerId)
    partner.parentId = newParentId
    await partner.save()
    return partner
  }
  /**
   * Create a Partner with optional initial address inside a transaction.
   */
  async createPartner(dto: CreatePartnerDto): Promise<Partner> {
    return db.transaction(async (trx) => {
      const partner = new Partner()
      partner.fill({
        name: dto.name,
        isCompany: dto.isCompany ?? false,
        parentId: dto.parentId ?? null,
        type: dto.type ?? 'contact',
        email: dto.email ?? null,
        phone: dto.phone ?? null,
        website: dto.website ?? null,
        vat: dto.vat ?? null,
        isCustomer: dto.isCustomer ?? true,
        isSupplier: dto.isSupplier ?? false,
        useCreditLimit: dto.useCreditLimit ?? false,
        creditLimit: dto.creditLimit ?? 0,
        companyId: dto.companyId ?? null,
        isActive: true,
      })

      partner.useTransaction(trx)
      await partner.save()

      if (dto.address && dto.address.addressLine1) {
        const address = new PartnerAddress()
        address.fill({
          partnerId: partner.id,
          type: dto.address.type ?? 'invoice',
          title: dto.address.title ?? 'Merkez',
          addressLine1: dto.address.addressLine1,
          addressLine2: dto.address.addressLine2 ?? null,
          city: dto.address.city ?? null,
          district: dto.address.district ?? null,
          postalCode: dto.address.postalCode ?? null,
          countryId: dto.address.countryId ?? null,
          isDefault: true,
        })
        address.useTransaction(trx)
        await address.save()
      }

      return partner
    })
  }

  /**
   * Add a new address to a partner, managing default address flags.
   */
  async addAddress(
    partnerId: number,
    dto: {
      type: AddressType
      title?: string
      addressLine1: string
      addressLine2?: string
      city?: string
      district?: string
      postalCode?: string
      countryId?: number | null
      isDefault?: boolean
    }
  ): Promise<PartnerAddress> {
    return db.transaction(async (trx) => {
      if (dto.isDefault) {
        // Reset previous default for same address type
        await PartnerAddress.query({ client: trx })
          .where('partner_id', partnerId)
          .where('type', dto.type)
          .update({ is_default: false })
      }

      const address = new PartnerAddress()
      address.fill({
        partnerId,
        type: dto.type,
        title: dto.title ?? null,
        addressLine1: dto.addressLine1,
        addressLine2: dto.addressLine2 ?? null,
        city: dto.city ?? null,
        district: dto.district ?? null,
        postalCode: dto.postalCode ?? null,
        countryId: dto.countryId ?? null,
        isDefault: dto.isDefault ?? false,
      })
      address.useTransaction(trx)
      await address.save()

      return address
    })
  }
}

export const partnerService = new PartnerService()
