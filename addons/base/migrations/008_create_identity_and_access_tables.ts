import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Users Table (Drop legacy table if existed or recreate with full enterprise fields)
    const hasUsers = await this.schema.hasTable('users')
    if (hasUsers) {
      this.schema.dropTable('users')
    }

    this.schema.createTable('users', (table) => {
      table.increments('id').primary()
      table.string('full_name', 100).nullable()
      table.string('email', 254).notNullable().unique()
      table.string('password', 255).notNullable()
      table.boolean('is_superuser').notNullable().defaultTo(false)
      table.string('status', 20).notNullable().defaultTo('active') // 'active', 'inactive', 'suspended'
      table.integer('default_company_id').unsigned().nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Companies Table
    this.schema.createTable('companies', (table) => {
      table.increments('id').primary()
      table.string('name', 150).notNullable()
      table.string('code', 50).notNullable().unique()
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. User ↔ Company Membership (allowed companies)
    this.schema.createTable('user_companies', (table) => {
      table.increments('id').primary()
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')
      table.unique(['user_id', 'company_id'])
    })

    // 4. Roles Table
    this.schema.createTable('roles', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.string('code', 100).notNullable().unique()
      table.string('addon', 50).notNullable().defaultTo('base')
      table.text('description').nullable()
      table.boolean('is_system').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 5. Permissions Table (<addon>.<resource>.<action>)
    this.schema.createTable('permissions', (table) => {
      table.increments('id').primary()
      table.string('name', 150).notNullable()
      table.string('code', 150).notNullable().unique()
      table.string('addon', 50).notNullable().defaultTo('base')
      table.string('category', 50).notNullable().defaultTo('Genel')
      table.text('description').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 6. Role Permissions (RBAC Matrix)
    this.schema.createTable('role_permissions', (table) => {
      table.increments('id').primary()
      table
        .integer('role_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('roles')
        .onDelete('CASCADE')
      table
        .integer('permission_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('permissions')
        .onDelete('CASCADE')
      table.unique(['role_id', 'permission_id'])
    })

    // 7. User Roles (Company-Aware Assignment)
    this.schema.createTable('user_roles', (table) => {
      table.increments('id').primary()
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table
        .integer('role_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('roles')
        .onDelete('CASCADE')
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('user_roles')
    this.schema.dropTableIfExists('role_permissions')
    this.schema.dropTableIfExists('permissions')
    this.schema.dropTableIfExists('roles')
    this.schema.dropTableIfExists('user_companies')
    this.schema.dropTableIfExists('companies')
    this.schema.dropTableIfExists('users')
  }
}
