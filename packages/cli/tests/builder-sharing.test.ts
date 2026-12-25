/** Module builder · izne bağlı alan, toplu işlem, yazışma ve ekip kuralının tanım denetimi (ADR-0023, ADR-0024). */
import { describe, expect, it } from 'vitest'
import { checkDefinition, readDefinition, type EntityDefinition } from '../src/definition.ts'
import { checkFeaturesChange, resolveFeatures, teamChoices, type FeaturesInput, type FeatureTarget, type OwnEntity } from '../src/features.ts'
import { buildFields, type FieldInput } from '../src/fields.ts'

const NAME: FieldInput = { name: 'name', type: 'text', required: true }
const COST: FieldInput = { name: 'cost', type: 'money', permission: 'cost' }
const check = (fields: FieldInput[], over: Partial<EntityDefinition> = {}) => checkDefinition(readDefinition(JSON.stringify({ version: 1, name: 'job', fields, ...over })))
const step = (over: object): Partial<EntityDefinition> => ({ states: [{ id: 'open' }, { id: 'done' }], transitions: [{ id: 'finish', from: ['open'], to: 'done', ...over }] })

describe('izne bağlı alan', () => {
  it('değerin dolaylı görüneceği ya da kayıt açmayı engelleyeceği yerde kullanılamaz', () => {
    expect(check([NAME, COST]).fields[1]).toMatchObject({ permission: 'cost' })
    expect(() => check([NAME, { ...COST, required: true }])).toThrow(/izni olmayan kayıt açamaz/)
    expect(() => check([NAME, { ...COST, default: '5' }])).toThrow(/varsayılan/)
    expect(() => check([NAME, { ...COST, permission: 'all' }])).toThrow(/ayrılmış/)
    expect(() => check([NAME, { ...COST, permission: 'Maliyet' }])).toThrow(/küçük harf/)
    expect(() => check([NAME, { name: 'code', type: 'code', permission: 'cost' }])).toThrow(/bağlanamaz/)
    expect(() => check([COST])).toThrow(/izne bağlı olmayan en az bir alan/)
    expect(() => check([NAME, COST], step({ ask: [{ field: 'cost' }] }))).toThrow(/izne bağlı "cost"/)
    expect(() => check([NAME, COST], step({ id: 'read-cost' }))).toThrow(/read-cost/)
  })
})

describe('ekip, toplu işlem ve yazışma', () => {
  const user = { type: 'relation', target: 'base.user' } as const
  const built = (inputs: FieldInput[]) => buildFields(inputs, { record: true })
  const ENTITIES: Record<string, OwnEntity> = {
    'crew': { tableProp: 'crews', fields: built([NAME, { name: 'leadId', ...user }]) },
    'crew-member': { tableProp: 'crewMembers', fields: built([{ name: 'crewId', type: 'relation', target: 'crew' }, { name: 'userId', ...user }]) },
    'visit': { tableProp: 'visits', fields: built([{ name: 'crewId', type: 'relation', target: 'crew' }]) },
  }
  const FIELDS = [NAME, { name: 'ownerId', ...user }, { name: 'crewId', type: 'relation', target: 'crew' }, { name: 'email', type: 'text' }, COST] as FieldInput[]
  const resolve = (input: FeaturesInput, over: Partial<FeatureTarget> = {}) =>
    resolveFeatures(input, { moduleId: 'saha', name: 'job', pluralLabel: 'İşler', tableProp: 'jobs', fields: built(FIELDS), relations: {}, entityOf: (n) => ENTITIES[n], ...over }, [])
  const TEAM = { field: 'crewId', members: 'crew-member', lead: 'leadId' }
  const ruled = (team?: object): FeaturesInput => ({ ownership: { field: 'ownerId', ...(team ? { team: team as never } : {}) } })

  it('ekip kuralı üyelik kaydını ve liderin alanını bulur', () => {
    expect(resolve(ruled(TEAM)).team).toMatchObject({ members: { tableProp: 'crewMembers', group: 'crew_id', user: 'user_id' }, lead: { tableProp: 'crews', column: 'lead_id' } })
    expect(() => resolve(ruled({ ...TEAM, members: 'yok' }))).toThrow(/önce üyelik kaydını oluşturun/)
    expect(() => resolve(ruled({ ...TEAM, members: 'visit' }))).toThrow(/kullanıcıya/)
    expect(() => resolve(ruled({ ...TEAM, field: 'ownerId' }))).toThrow(/ekip kaydına bağlantı/)
    expect(() => resolve(ruled({ ...TEAM, lead: 'name' }))).toThrow(/kullanıcı bağlantısı/)
  })

  it('ekip kuralı sonradan eklenir ama kaldırılamaz; yazışma kapatılamaz', () => {
    const [plain, team] = [resolve(ruled()), resolve(ruled(TEAM))]
    expect(() => checkFeaturesChange(plain, team)).not.toThrow()
    expect(() => checkFeaturesChange(team, resolve(ruled({ field: 'crewId', members: 'crew-member' })))).not.toThrow()
    expect(() => checkFeaturesChange(team, plain)).toThrow(/ekip kuralı/)
    expect(() => checkFeaturesChange(resolve({ messages: {} }), resolve({}))).toThrow(/yazışma sonradan kapatılamaz/)
  })

  it('yazışmanın alıcısı herkese açık bir metin alanıdır', () => {
    expect(resolve({ messages: { email: 'email' } }).messages?.email?.name).toBe('email')
    expect(resolve({ messages: {} }).messages).toEqual({})
    expect(() => resolve({ messages: { email: 'crewId' } })).toThrow(/metin alanı/)
    expect(() => resolve({ messages: { email: 'cost' } })).toThrow(/izne bağlı/)
    expect(() => resolve({ messages: { email: 'yok' } })).toThrow(/alanı yok/)
  })

  it('toplu işlemler düğmelerden ve silmeden gelir', () => {
    const { machine } = check([NAME], step({ bulk: true }))
    expect(resolve({ bulkDelete: true }, { machine }).bulk).toEqual(['finish', 'delete'])
    expect(resolve({}).bulk).toEqual([])
    const clash = check([NAME], step({ id: 'bulk-x', bulk: true })).machine
    expect(() => resolve({}, { machine: clash })).toThrow(/"bulk-"/)
  })

  it('düzenleyicinin seçenekleri kayıtların kendi modülündeki bağlantılarından gelir', () => {
    expect(teamChoices([{ name: 'crew-member', label: 'Üye', fields: [{ name: 'crewId', type: 'relation', target: 'crew' }, { name: 'userId', ...user, label: 'Kişi' }] }])).toEqual([
      { name: 'crew-member', label: 'Üye', links: ['crew'], users: [{ name: 'userId', label: 'Kişi' }] },
    ])
  })
})
