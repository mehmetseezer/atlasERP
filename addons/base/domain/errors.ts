import { ConflictError, NotFoundError, __ } from '@atlas/kernel'

export const companyNotFound = (id: string) => new NotFoundError(__('Şirket bulunamadı.'), { details: { id } })
export const userNotFound = (id: string) => new NotFoundError(__('Kullanıcı bulunamadı.'), { details: { id } })
export const roleNotFound = (id: string) => new NotFoundError(__('Rol bulunamadı.'), { details: { id } })

/** Base iş kuralı 1: kurulumda en az bir etkin sistem yöneticisi kalmalı. */
export const lastAdmin = () =>
  new ConflictError(
    __('Son sistem yöneticisinin yetkisi kaldırılamaz. Önce başka bir kullanıcıya sistem yöneticisi rolü verin.')
  )
