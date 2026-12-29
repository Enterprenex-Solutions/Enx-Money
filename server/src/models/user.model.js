const db = require('../config/db.config');
const { generateUuid } = require('../utils/crypto.util');

class UserModel {
  /**
   * Find user by email
   */
  static async findByEmail(email) {
    if (!email) return null;
    const normalizedEmail = email.toLowerCase().trim();
    if (db.isConnected()) {
      const rows = await db.query('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1', [normalizedEmail]);
      return rows[0] || null;
    }
    // In-memory fallback: direct get first, then case-insensitive scan
    const direct = db.inMemoryStore.users.get(normalizedEmail);
    if (direct) return direct;
    for (const [key, user] of db.inMemoryStore.users.entries()) {
      if (key.toLowerCase().trim() === normalizedEmail || (user.email && user.email.toLowerCase().trim() === normalizedEmail)) {
        return user;
      }
    }
    return null;
  }

  /**
   * Find user by phone number
   */
  static async findByPhone(phone) {
    if (!phone) return null;
    return this.findByIdentifier(phone);
  }

  /**
   * Find user by email or phone
   */
  static async findByIdentifier(identifier) {
    if (!identifier) return null;
    const input = identifier.toLowerCase().trim();
    const cleanDigits = identifier.replace(/\D/g, '');

    if (db.isConnected()) {
      // 1. Direct match on email or phone
      let rows = await db.query(
        'SELECT * FROM users WHERE LOWER(email) = ? OR phone = ? LIMIT 1',
        [input, input]
      );
      if (rows[0]) return rows[0];

      // 2. Match last 10 digits of phone number if numeric input
      if (cleanDigits.length >= 10) {
        const last10 = cleanDigits.slice(-10);
        rows = await db.query(
          `SELECT * FROM users 
           WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '+', ''), '-', ''), '(', '') LIKE ?
           LIMIT 1`,
          [`%${last10}`]
        );
        if (rows[0]) return rows[0];
      }
      return null;
    }

    // In-memory fallback
    for (const user of db.inMemoryStore.users.values()) {
      const userPhoneDigits = (user.phone || '').replace(/\D/g, '');
      if (user.email.toLowerCase() === input || user.phone === input) return user;
      if (cleanDigits.length >= 10 && userPhoneDigits.endsWith(cleanDigits.slice(-10))) return user;
    }
    return null;
  }

  /**
   * Find user by ID
   */
  static async findById(id) {
    if (id === null || id === undefined) return null;
    if (db.isConnected()) {
      const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
      return rows[0] || null;
    }
    // In-memory fallback
    for (const user of db.inMemoryStore.users.values()) {
      if (String(user.id) === String(id)) return user;
    }
    return null;
  }

  /**
   * Create a new user (or reuse existing account if already present)
   */
  static async createVerifiedAccount({
    email,
    phone,
    name,
    passwordHash,
    emailProof,
    mobileProof = null,
    consentGiven = false,
    isAdult = null,
  }) {
    if (!email || !phone || !passwordHash || !emailProof?.jti) {
      throw new Error('Missing verified account details');
    }

    const proofsToConsume = mobileProof?.jti ? [emailProof, mobileProof] : [emailProof];
    const now = new Date();

    if (!db.isConnected()) {
      db.inMemoryStore.usedRegistrationProofs = db.inMemoryStore.usedRegistrationProofs || new Set();
      for (const proof of proofsToConsume) {
        if (!Number.isFinite(proof.exp) || proof.exp * 1000 <= Date.now()) {
          const error = new Error('Registration proof expired.');
          error.statusCode = 400;
          error.code = 'INVALID_VERIFICATION_PROOF';
          throw error;
        }
        if (db.inMemoryStore.usedRegistrationProofs.has(proof.jti)) {
          const error = new Error('Verification proof already used.');
          error.statusCode = 409;
          error.code = 'VERIFICATION_PROOF_USED';
          throw error;
        }
      }

      const normalizedEmail = email.toLowerCase().trim();
      if (await this.findByEmail(normalizedEmail) || await this.findByPhone(phone)) {
        const error = new Error('Email or mobile number is already registered.');
        error.statusCode = 409;
        error.code = 'ALREADY_REGISTERED';
        throw error;
      }

      for (const proof of proofsToConsume) {
        db.inMemoryStore.usedRegistrationProofs.add(proof.jti);
      }

      const id = generateUuid();
      const user = {
        id,
        email: normalizedEmail,
        name,
        phone,
        password_hash: passwordHash,
        passwordHash,
        role: (process.env.ADMIN_EMAIL && normalizedEmail === process.env.ADMIN_EMAIL.toLowerCase().trim()) ? 'admin' : 'user',
        status: 'ACTIVE',
        is_email_verified: true,
        isEmailVerified: true,
        is_mobile_verified: Boolean(mobileProof),
        isMobileVerified: Boolean(mobileProof),
        consentGiven: consentGiven === true,
        consentTimestamp: consentGiven === true ? now.toISOString() : null,
        isAdult: typeof isAdult === 'boolean' ? isAdult : null,
        kyc_tier: 'NOT VERIFIED',
        created_at: now,
        updated_at: now,
      };
      db.inMemoryStore.users.set(normalizedEmail, user);
      if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      return user;
    }

    const id = generateUuid();
    const connection = await db.getPool().getConnection();
    let reusable = true;

    try {
      await connection.beginTransaction();

      for (const proof of proofsToConsume) {
        if (!Number.isFinite(proof.exp) ||
            proof.exp * 1000 <= Date.now()) {
          const error = new Error('Registration proof expired.');
          error.statusCode = 400;
          error.code = 'INVALID_VERIFICATION_PROOF';
          throw error;
        }

        try {
          await connection.execute(
            `INSERT INTO registration_proof_usage
             (proof_id, expires_at) VALUES (?, ?)`,
            [proof.jti, new Date(proof.exp * 1000)]
          );
        } catch (err) {
          if (err.code === 'ER_DUP_ENTRY') {
            const error = new Error('Verification proof already used.');
            error.statusCode = 409;
            error.code = 'VERIFICATION_PROOF_USED';
            throw error;
          }
          throw err;
        }
      }

      try {
        await connection.execute(
          `INSERT INTO users (
            id, email, name, phone, password_hash,
            status, is_email_verified, is_mobile_verified,
            created_at, updated_at,
            consent_given, consent_timestamp, is_adult
          ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', TRUE, ?, ?, ?, ?, ?, ?)`,
          [
            id, email, name, phone, passwordHash, Boolean(mobileProof), now, now,
            consentGiven === true,
            consentGiven === true ? now : null,
            typeof isAdult === 'boolean' ? isAdult : null
          ]
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          const error = new Error('Email or mobile number is already registered.');
          error.statusCode = 409;
          error.code = 'ALREADY_REGISTERED';
          throw error;
        }
        throw err;
      }

      await connection.commit();

      return {
        id,
        email,
        name,
        phone,
        status: 'ACTIVE',
        is_email_verified: true,
        is_mobile_verified: Boolean(mobileProof),
        created_at: now,
        updated_at: now,
      };
    } catch (err) {
      try {
        await connection.rollback();
      } catch (_) {
        reusable = false;
        connection.destroy();
      }
      throw err;
    } finally {
      if (reusable) connection.release();
    }
  }

  static async create({
    email,
    name = null,
    phone = null,
    passwordHash = null,
    isBiometricEnabled = false,
    isEmailVerified = false,
    consentGiven = false,
    isAdult = true,
  }) {
    const normalizedEmail = email.toLowerCase().trim();
    const normalizedPhone = phone ? phone.trim() : null;
    const now = new Date();
    const verified = Boolean(isEmailVerified);

    // Check if account already exists to guarantee user_id is never duplicated
    const existing = await this.findByEmail(normalizedEmail);
    if (existing) {
      await this.updateUserDetails(existing.id, {
        name: name || existing.name,
        phone: normalizedPhone || existing.phone,
        passwordHash: (existing.password_hash || existing.passwordHash) ? (existing.password_hash || existing.passwordHash) : passwordHash,
        isBiometricEnabled: isBiometricEnabled !== undefined ? isBiometricEnabled : existing.is_biometric_enabled,
      });
      if (verified) {
        await this.setEmailVerified(existing.id);
      }
      return this.findById(existing.id);
    }

    const id = generateUuid();

    if (db.isConnected()) {
      await db.query(
        `INSERT INTO users (id, email, name, phone, password_hash, is_biometric_enabled, status, is_email_verified, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
        [id, normalizedEmail, name, normalizedPhone, passwordHash, Boolean(isBiometricEnabled), verified, now, now, now]
      );
      const createdUser = await this.findById(id);
      if (createdUser) {
        createdUser.consentGiven = Boolean(consentGiven);
        createdUser.consentTimestamp = consentGiven ? now.toISOString() : null;
        createdUser.isAdult = Boolean(isAdult);
        db.inMemoryStore.users.set(normalizedEmail, createdUser);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      }
      return createdUser;
    }

    // In-memory fallback
    const user = {
      id,
      email: normalizedEmail,
      name,
      phone: normalizedPhone,
      password_hash: passwordHash,
      passwordHash,
      role: (process.env.ADMIN_EMAIL && normalizedEmail === process.env.ADMIN_EMAIL.toLowerCase().trim()) ? 'admin' : 'user',
      is_biometric_enabled: Boolean(isBiometricEnabled),
      isBiometricEnabled: Boolean(isBiometricEnabled),
      consentGiven: Boolean(consentGiven),
      consentTimestamp: consentGiven ? now.toISOString() : null,
      isAdult: Boolean(isAdult),
      status: 'ACTIVE',
      is_email_verified: verified,
      isEmailVerified: verified,
      is_mobile_verified: false,
      isMobileVerified: false,
      kyc_tier: 'NOT VERIFIED',
      last_login_at: now,
      created_at: now,
      updated_at: now,
    };
    db.inMemoryStore.users.set(normalizedEmail, user);
    if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
    return user;
  }

  /**
   * Set user role (e.g. 'admin' or 'user')
   */
  static async setUserRole(id, role = 'user') {
    const now = new Date();
    const cleanRole = role === 'admin' ? 'admin' : 'user';
    if (db.isConnected()) {
      await db.query('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [cleanRole, now, id]);
      return this.findById(id);
    }
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(id)) {
        user.role = cleanRole;
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
        return user;
      }
    }
    return null;
  }

  /**
   * Update email verification status in database and in-memory store
   */
  static async setEmailVerified(id, isVerified = true) {
    const now = new Date();
    const verified = Boolean(isVerified);

    if (db.isConnected()) {
      await db.query('UPDATE users SET is_email_verified = ?, updated_at = ? WHERE id = ?', [verified, now, id]);
      const updated = await this.findById(id);
      if (updated && updated.email) {
        db.inMemoryStore.users.set(updated.email.toLowerCase().trim(), updated);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      }
      return updated;
    }

    // In-memory fallback
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(id)) {
        user.is_email_verified = verified;
        user.isEmailVerified = verified;
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
        return user;
      }
    }
    return null;
  }

  /**
   * Update full user details (e.g. completing registration after OTP)
   */
  static async findByVerifiedPhone(phone) {
    if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) {
      return null;
    }

    if (db.isConnected()) {
      const rows = await db.query(
        `SELECT * FROM users
         WHERE phone = ?
           AND is_mobile_verified = TRUE
           AND status = 'ACTIVE'
         LIMIT 1`,
        [phone]
      );

      return rows[0] || null;
    }

    if (process.env.NODE_ENV !== 'test') {
      const error = new Error('Verification database unavailable');
      error.statusCode = 503;
      throw error;
    }

    const matches = [...db.inMemoryStore.users.values()].filter(
      user => user.phone === phone &&
        Boolean(user.is_mobile_verified) &&
        user.status === 'ACTIVE'
    );

    return matches.length === 1 ? matches[0] : null;
  }

  static async setMobileVerified(id, verifiedPhone) {
    if (!verifiedPhone || !/^\+[1-9]\d{6,14}$/.test(verifiedPhone)) {
      throw new Error('Valid verified mobile number required');
    }

    const now = new Date();

    if (db.isConnected()) {
      const result = await db.query(
        `UPDATE users
         SET is_mobile_verified = TRUE, updated_at = ?
         WHERE id = ? AND phone = ? AND status = 'ACTIVE'`,
        [now, id, verifiedPhone]
      );

      if (result.affectedRows !== 1) {
        throw new Error('Mobile verification account mismatch');
      }

      const updated = await this.findById(id);

      if (updated && updated.email) {
        db.inMemoryStore.users.set(updated.email.toLowerCase().trim(), updated);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      }

      return updated;
    }

    if (process.env.NODE_ENV !== 'test') {
      const error = new Error('Verification database unavailable');
      error.statusCode = 503;
      throw error;
    }

    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (
        String(user.id) === String(id) &&
        user.phone === verifiedPhone &&
        user.status === 'ACTIVE'
      ) {
        user.is_mobile_verified = true;
        user.isMobileVerified = true;
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        return user;
      }
    }

    throw new Error('Mobile verification account mismatch');
  }

  static async updateUserDetails(id, { name, phone, passwordHash, isBiometricEnabled, securityQuestions }) {
    const now = new Date();
    if (db.isConnected()) {
      const fields = [];
      const values = [];

      if (name !== undefined) { fields.push('name = ?'); values.push(name); }
      if (phone !== undefined) {
        fields.push('is_mobile_verified = IF(phone <=> ?, is_mobile_verified, FALSE)');
        values.push(phone);
        fields.push('phone = ?');
        values.push(phone);
      }
      if (passwordHash !== undefined) {
        fields.push('password_hash = ?');
        values.push(passwordHash);
        fields.push('session_version = session_version + 1');
      }
      if (isBiometricEnabled !== undefined) { fields.push('is_biometric_enabled = ?'); values.push(Boolean(isBiometricEnabled)); }
      if (securityQuestions !== undefined) {
        fields.push('security_questions = ?');
        values.push(JSON.stringify(securityQuestions));
      }

      fields.push('updated_at = ?');
      values.push(now);
      values.push(id);

      await db.query(
        `UPDATE users SET ${fields.join(', ')} WHERE id = ?`,
        values
      );
      const updated = await this.findById(id);
      if (updated && updated.email) {
        if (securityQuestions !== undefined) updated.securityQuestions = securityQuestions;
        db.inMemoryStore.users.set(updated.email.toLowerCase().trim(), updated);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      }
      return updated;
    }

    // In-memory fallback
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(id)) {
        if (name !== undefined) user.name = name;
        if (phone !== undefined) {
          if (user.phone !== phone) {
            user.is_mobile_verified = false;
            user.isMobileVerified = false;
          }
          user.phone = phone;
        }
        if (passwordHash !== undefined) { user.password_hash = passwordHash; user.passwordHash = passwordHash; }
        if (isBiometricEnabled !== undefined) { user.is_biometric_enabled = Boolean(isBiometricEnabled); user.isBiometricEnabled = Boolean(isBiometricEnabled); }
        if (securityQuestions !== undefined) {
          user.security_questions = securityQuestions;
          user.securityQuestions = securityQuestions;
        }
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
        return user;
      }
    }
    return null;
  }

  /**
   * Update user last login timestamp
   */
  static async updateLastLogin(id) {
    const now = new Date();
    if (db.isConnected()) {
      await db.query('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
      return this.findById(id);
    }

    // In-memory fallback
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(id)) {
        user.last_login_at = now;
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        return user;
      }
    }
    return null;
  }

  /**
   * Update user phone number
   */
  static async updatePhone(id, phone) {
    const now = new Date();
    if (db.isConnected()) {
      await db.query('UPDATE users SET is_mobile_verified = IF(phone <=> ?, is_mobile_verified, FALSE), phone = ?, updated_at = ? WHERE id = ?', [phone, phone, now, id]);
      const updated = await this.findById(id);
      if (updated && updated.email) {
        db.inMemoryStore.users.set(updated.email.toLowerCase().trim(), updated);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      }
      return updated;
    }

    // In-memory fallback
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(id)) {
        if (user.phone !== phone) {
          user.is_mobile_verified = false;
          user.isMobileVerified = false;
        }
        user.phone = phone;
        user.updated_at = now;
        db.inMemoryStore.users.set(email, user);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
        return user;
      }
    }
    return null;
  }

  /**
   * Delete or anonymize user account and personal data (Google Play Policy Compliance)
   */
  /**
   * Disable account access after verified deletion confirmation.
   * Financial records are retained pending approved retention policy.
   */
  static async deactivateForDeletion({ userId, email, sessionVersion }) {
    if (!db.isConnected()) {
      const error = new Error('Account deletion database unavailable.');
      error.statusCode = 503;
      throw error;
    }

    const connection = await db.getPool().getConnection();

    try {
      await connection.beginTransaction();

      const [result] = await connection.query(
        `UPDATE users
         SET status = 'DELETED',
             session_version = session_version + 1,
             password_hash = NULL,
             security_questions = NULL,
             is_biometric_enabled = FALSE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND LOWER(email) = ?
           AND status = 'ACTIVE'
           AND is_email_verified = TRUE
           AND session_version = ?`,
        [userId, email, sessionVersion]
      );

      if (result.affectedRows !== 1) {
        const error = new Error('Account state changed. Please request a new confirmation code.');
        error.statusCode = 409;
        throw error;
      }

      await connection.query(
        'DELETE FROM user_devices WHERE user_id = ?',
        [userId]
      );

      await connection.query(
        'DELETE FROM device_approval_requests WHERE user_id = ?',
        [userId]
      );

      await connection.query(
        'DELETE FROM security_recovery_attempts WHERE user_id = ?',
        [userId]
      );

      const deletionPrefix =
        `deletion:${String(userId).toLowerCase()}:%`;

      await connection.query(
        `DELETE FROM otps
         WHERE LOWER(email) = ?
            OR email LIKE ?`,
        [email, deletionPrefix]
      );

      await connection.query(
        `DELETE FROM otp_locks
         WHERE LOWER(identifier) = ?
            OR identifier LIKE ?`,
        [email, deletionPrefix]
      );

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    for (const [key, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === String(userId)) {
        db.inMemoryStore.users.delete(key);
      }
    }

    for (const [key, device] of db.inMemoryStore.devices.entries()) {
      if (String(device.user_id ?? device.userId) === String(userId)) {
        db.inMemoryStore.devices.delete(key);
      }
    }

    for (const [key, request] of db.inMemoryStore.deviceApprovalRequests.entries()) {
      if (String(request.user_id ?? request.userId) === String(userId)) {
        db.inMemoryStore.deviceApprovalRequests.delete(key);
      }
    }

    db.saveResilienceStore();

    return true;
  }

  static async deleteUser(id) {
    const now = new Date();
    const strId = String(id);

    // Purge associated business data from in-memory resilience stores
    for (const [key, cust] of db.inMemoryStore.customers.entries()) {
      if (String(cust.userId) === strId) db.inMemoryStore.customers.delete(key);
    }
    for (const [key, supp] of db.inMemoryStore.suppliers.entries()) {
      if (String(supp.userId) === strId) db.inMemoryStore.suppliers.delete(key);
    }
    for (const [key, prod] of db.inMemoryStore.products.entries()) {
      if (String(prod.userId) === strId) db.inMemoryStore.products.delete(key);
    }
    for (const [key, inv] of db.inMemoryStore.invoices.entries()) {
      if (String(inv.userId) === strId) db.inMemoryStore.invoices.delete(key);
    }
    for (const [key, tx] of db.inMemoryStore.transactions.entries()) {
      if (String(tx.userId) === strId) db.inMemoryStore.transactions.delete(key);
    }
    for (const [key, entry] of db.inMemoryStore.khataEntries.entries()) {
      if (String(entry.userId) === strId) db.inMemoryStore.khataEntries.delete(key);
    }
    for (const [key, po] of db.inMemoryStore.purchaseOrders.entries()) {
      if (String(po.userId) === strId) db.inMemoryStore.purchaseOrders.delete(key);
    }
    for (const [key, dev] of db.inMemoryStore.devices.entries()) {
      if (String(dev.user_id || dev.userId) === strId) db.inMemoryStore.devices.delete(key);
    }

    // DPDP Act 2023 Section 12 (Right to Erasure):
    // Cascading purge across auxiliary stores (cards, KYC identities, wallets)
    try {
      const CardModel = require('./card.model');
      await CardModel.purgeByUserId(strId);
      await CardModel.purgeByUserId(Number(id));
    } catch (_) {}

    try {
      const KycIdentityModel = require('./kycIdentity.model');
      KycIdentityModel.purgeUserData(strId);
      KycIdentityModel.purgeUserData(Number(id));
    } catch (_) {}

    try {
      const KycRecordModel = require('./kycRecord.model');
      KycRecordModel.purgeUserData(strId);
      KycRecordModel.purgeUserData(Number(id));
    } catch (_) {}

    try {
      const MultiAssetWalletModel = require('./multiAssetWallet.model');
      MultiAssetWalletModel.purgeUserData(strId);
      MultiAssetWalletModel.purgeUserData(Number(id));
    } catch (_) {}

    if (db.isConnected()) {
      try {
        await db.query(`DELETE FROM customers WHERE user_id = ?`, [id]);
        await db.query(`DELETE FROM suppliers WHERE user_id = ?`, [id]);
        await db.query(`DELETE FROM transactions WHERE user_id = ?`, [id]);
        await db.query(`DELETE FROM devices WHERE user_id = ?`, [id]);
        await db.query(
          `UPDATE users SET status = 'DELETED', name = 'Deleted User', email = CONCAT('deleted_', id, '@deleted.enxmoney.local'), phone = NULL, password_hash = 'DELETED', updated_at = ? WHERE id = ?`,
          [now, id]
        );
      } catch (err) {
        console.warn('[UserModel] Error during MySQL account deletion purge:', err.message);
      }
      for (const [email, user] of db.inMemoryStore.users.entries()) {
        if (String(user.id) === strId) {
          db.inMemoryStore.users.delete(email);
          break;
        }
      }
      if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
      return true;
    }

    // In-memory fallback
    for (const [email, user] of db.inMemoryStore.users.entries()) {
      if (String(user.id) === strId) {
        db.inMemoryStore.users.delete(email);
        user.status = 'DELETED';
        user.name = 'Deleted User';
        user.phone = null;
        user.password_hash = 'DELETED';
        user.passwordHash = 'DELETED';
        user.updated_at = now;
        db.inMemoryStore.users.set(`deleted_${id}@deleted.enxmoney.local`, user);
        if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
        return true;
      }
    }
    if (typeof db.saveResilienceStore === 'function') db.saveResilienceStore();
    return false;
  }
}

module.exports = UserModel;
