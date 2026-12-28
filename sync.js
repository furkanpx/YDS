/* =========================================================================
   60 Günlük YDS Kampı — AES-256-GCM Encryption & Direct Git Repo Sync
   - Public GitHub repo safe: commits ONLY AES-256-GCM encrypted JSON blobs
   - Key derivation: PBKDF2-SHA256 (250,000 iterations, random 16-byte salt)
   - Authenticated encryption: AES-256-GCM (random 12-byte IV)
   - Direct GitHub Contents API: tracks progress history via real Git commits
   - Encrypted PC -> Phone Setup Code for effortless mobile pairing
   ========================================================================= */

(function (global) {
  'use strict';

  const PBKDF2_ITERATIONS = 250000;
  const SETUP_PREFIX = 'YDSSETUP1:';

  function hasWebCrypto() {
    return Boolean(global.crypto && global.crypto.subtle && global.crypto.getRandomValues);
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    return bytesToBase64(bytes);
  }

  function base64ToUtf8(b64) {
    const bytes = base64ToBytes(b64);
    return new TextDecoder().decode(bytes);
  }

  async function deriveAesKey(passphrase, saltBytes, iterations = PBKDF2_ITERATIONS) {
    if (!hasWebCrypto()) {
      throw new Error('Tarayıcı Web Crypto API desteklemiyor (HTTPS veya localhost üzerinden açın).');
    }
    const pass = String(passphrase || '');
    if (pass.length < 4) {
      throw new Error('Şifreleme parolası en az 4 karakter olmalıdır.');
    }
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(pass),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  const YdsCrypto = {
    isSupported: hasWebCrypto,

    async encryptObject(plainObj, passphrase) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
      const plaintextBytes = new TextEncoder().encode(JSON.stringify(plainObj));
      const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintextBytes
      );
      return {
        app: 'yds-60-gun-kampi',
        version: 1,
        alg: 'AES-256-GCM',
        kdf: 'PBKDF2-SHA256',
        iterations: PBKDF2_ITERATIONS,
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
        updatedAt: new Date().toISOString()
      };
    },

    async decryptObject(envelope, passphrase) {
      if (!envelope || envelope.alg !== 'AES-256-GCM' || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
        throw new Error('Geçersiz şifreli veri formatı.');
      }
      const salt = base64ToBytes(envelope.salt);
      const iv = base64ToBytes(envelope.iv);
      const ct = base64ToBytes(envelope.ciphertext);
      const iter = Number(envelope.iterations) || PBKDF2_ITERATIONS;
      const key = await deriveAesKey(passphrase, salt, iter);
      try {
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv },
          key,
          ct
        );
        return JSON.parse(new TextDecoder().decode(plainBuf));
      } catch {
        throw new Error('Parola hatalı veya şifreli veri bozulmuş.');
      }
    },

    async createSetupCode(cfgObj, passphrase) {
      const env = await this.encryptObject(cfgObj, passphrase);
      return SETUP_PREFIX + utf8ToBase64(JSON.stringify(env));
    },

    async parseSetupCode(code, passphrase) {
      const trimmed = String(code || '').trim();
      if (!trimmed.startsWith(SETUP_PREFIX)) {
        throw new Error('Kurulum kodu "YDSSETUP1:" ile başlamalıdır.');
      }
      const envJson = base64ToUtf8(trimmed.slice(SETUP_PREFIX.length));
      const env = JSON.parse(envJson);
      return this.decryptObject(env, passphrase);
    },

    async hashVerifier(passphrase, saltB64) {
      const salt = saltB64 ? base64ToBytes(saltB64) : crypto.getRandomValues(new Uint8Array(16));
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(String(passphrase || '')),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
      );
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
        keyMaterial,
        256
      );
      return { salt: bytesToBase64(salt), hash: bytesToBase64(new Uint8Array(bits)) };
    }
  };

  /* ---------- Direct GitHub Repo Encrypted Progress API ---------- */
  function detectGitHubPagesRepo() {
    try {
      const host = global.location.hostname || '';
      const path = global.location.pathname || '';
      if (host.endsWith('.github.io')) {
        const owner = host.replace(/\.github\.io$/i, '');
        const segs = path.split('/').filter(Boolean);
        const repo = segs.length > 0 ? segs[0] : `${owner}.github.io`;
        return { owner, repo };
      }
    } catch { /* ignore */ }
    return { owner: 'furkanpx', repo: 'YDS' };
  }

  function sanitizePath(p) {
    let clean = String(p || 'progress/yds-progress.enc.json').trim().replace(/^\/+/, '');
    if (!clean) clean = 'progress/yds-progress.enc.json';
    if (!clean.endsWith('.json')) clean += '.enc.json';
    return clean;
  }

  function normalizeToken(raw) {
    return String(raw || '')
      .trim()
      .replace(/^(Bearer|token)\s+/i, '')
      .replace(/\s+/g, '');
  }

  function validateTokenFormat(token) {
    if (!token) return 'Git\'e commit atmak için GitHub Personal Access Token gerekli.';
    if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)/i.test(token)) {
      return 'Token formatı geçersiz: GitHub hesap şifreni veya token adını değil, "github_pat_..." ya da "ghp_..." ile başlayan Personal Access Token değerini yapıştırmalısın.';
    }
    return '';
  }

  function ghHeaders(token) {
    const clean = normalizeToken(token);
    const h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (clean) h['Authorization'] = `Bearer ${clean}`;
    return h;
  }

  function encodeRepoPath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  const YdsGitSync = {
    detectGitHubPagesRepo,
    sanitizePath,
    normalizeToken,

    async getRemoteFile(cfg, allowAnonFallback = false) {
      const owner = (cfg.owner || '').trim();
      const repo = (cfg.repo || '').trim();
      const branch = (cfg.branch || 'main').trim();
      const filePath = sanitizePath(cfg.filePath);
      const token = normalizeToken(cfg.token);
      if (!owner || !repo) throw new Error('GitHub kullanıcı adı ve repo adı gerekli.');

      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`;
      let res = await fetch(url, { headers: ghHeaders(token), cache: 'no-store' });

      if (res.status === 401 && allowAnonFallback && token) {
        // Public repo read fallback without broken token
        res = await fetch(url, { headers: ghHeaders(''), cache: 'no-store' });
      }
      if (res.status === 404) return null;
      if (res.status === 401) {
        throw new Error('GitHub Token geçersiz (401 Bad credentials): Token hatalı, eksik kopyalanmış, iptal edilmiş veya süresi dolmuş. GitHub hesap şifresi yerine "github_pat_..." / "ghp_..." token\'ı girin.');
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`GitHub okuma hatası (${res.status})${errBody ? ': ' + errBody.slice(0, 120) : ''}`);
      }
      const data = await res.json();
      const text = base64ToUtf8(data.content || '');
      return {
        sha: data.sha,
        envelope: JSON.parse(text),
        htmlUrl: data.html_url
      };
    },

    async pushEncryptedState(cfg, passphrase, stateObj) {
      const owner = (cfg.owner || '').trim();
      const repo = (cfg.repo || '').trim();
      const branch = (cfg.branch || 'main').trim();
      const token = normalizeToken(cfg.token);
      const filePath = sanitizePath(cfg.filePath);

      if (!owner || !repo) throw new Error('GitHub kullanıcı adı ve repo adı gerekli.');
      const tokenErr = validateTokenFormat(token);
      if (tokenErr) throw new Error(tokenErr);
      if (!passphrase || passphrase.length < 4) throw new Error('Şifreleme parolası en az 4 karakter olmalı.');

      // Fetch current SHA if file exists (handles updates cleanly)
      let currentSha = null;
      const existing = await this.getRemoteFile({ ...cfg, token }, false);
      if (existing) currentSha = existing.sha;

      const envelope = await YdsCrypto.encryptObject(stateObj, passphrase);
      const contentStr = JSON.stringify(envelope, null, 2) + '\n';
      const nowLabel = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

      const body = {
        message: `sync(progress): encrypted snapshot ${nowLabel}`,
        content: utf8ToBase64(contentStr),
        branch
      };
      if (currentSha) body.sha = currentSha;

      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(filePath)}`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          ...ghHeaders(token),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (res.status === 401) {
          throw new Error('GitHub Token geçersiz (401 Bad credentials): Yeni bir Fine-Grained Token oluşturup eksiksiz yapıştırın.');
        }
        if (res.status === 403) {
          throw new Error('Yetki hatası (403): Token\'da bu repo (YDS) için "Contents: Read and write" izni verilmiş olmalı.');
        }
        if (res.status === 404) {
          throw new Error('Repo/Branch bulunamadı (404): Kullanıcı adı (furkanpx), repo adı (YDS) ve branch (main) doğruluğunu ve token\'ın bu repoya erişimini kontrol edin.');
        }
        if (res.status === 409) {
          throw new Error('Çakışma (409): Başka cihazdan yeni kayıt gelmiş. Önce "Git\'ten Çek & Çöz" yapıp tekrar kaydet.');
        }
        throw new Error(`GitHub kayıt hatası (${res.status}): ${errText.slice(0, 140)}`);
      }

      const data = await res.json();
      return {
        sha: data.content && data.content.sha,
        commitSha: data.commit && data.commit.sha,
        commitUrl: data.commit && data.commit.html_url,
        updatedAt: envelope.updatedAt
      };
    },

    async pullEncryptedState(cfg, passphrase) {
      if (!passphrase || passphrase.length < 4) {
        throw new Error('Şifreyi çözmek için şifreleme parolasını girin.');
      }
      const remote = await this.getRemoteFile(cfg, true);
      if (!remote) {
        throw new Error('Bu repo yolunda henüz şifreli ilerleme dosyası yok. Önce "Git\'e Kaydet" yapın.');
      }
      const decrypted = await YdsCrypto.decryptObject(remote.envelope, passphrase);
      return {
        state: decrypted,
        sha: remote.sha,
        updatedAt: remote.envelope.updatedAt
      };
    },

    async fetchHistory(cfg, limit = 6) {
      const owner = (cfg.owner || '').trim();
      const repo = (cfg.repo || '').trim();
      const branch = (cfg.branch || 'main').trim();
      const filePath = sanitizePath(cfg.filePath);
      if (!owner || !repo) return [];

      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath)}&per_page=${limit}&_=${Date.now()}`;
      let res = await fetch(url, { headers: ghHeaders(cfg.token), cache: 'no-store' });
      if (res.status === 401 && cfg.token) {
        res = await fetch(url, { headers: ghHeaders(''), cache: 'no-store' });
      }
      if (!res.ok) return [];
      const list = await res.json();
      if (!Array.isArray(list)) return [];
      return list.map(c => ({
        sha: c.sha,
        shortSha: c.sha.slice(0, 7),
        date: c.commit && c.commit.committer ? c.commit.committer.date : '',
        message: c.commit ? c.commit.message : '',
        url: c.html_url
      }));
    },

    async pullAtCommit(cfg, commitSha, passphrase) {
      const owner = (cfg.owner || '').trim();
      const repo = (cfg.repo || '').trim();
      const filePath = sanitizePath(cfg.filePath);
      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(commitSha)}`;
      let res = await fetch(url, { headers: ghHeaders(cfg.token), cache: 'no-store' });
      if (res.status === 401 && cfg.token) {
        res = await fetch(url, { headers: ghHeaders(''), cache: 'no-store' });
      }
      if (!res.ok) throw new Error(`Commit okuma hatası (${res.status})`);
      const data = await res.json();
      const env = JSON.parse(base64ToUtf8(data.content || ''));
      return YdsCrypto.decryptObject(env, passphrase);
    },

    async testConnection(cfg) {
      const owner = (cfg.owner || '').trim();
      const repo = (cfg.repo || '').trim();
      const token = normalizeToken(cfg.token);
      if (!owner || !repo) throw new Error('Kullanıcı adı ve repo adı gerekli.');
      const fmtErr = validateTokenFormat(token);
      if (fmtErr) throw new Error(fmtErr);

      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?_=${Date.now()}`;
      const res = await fetch(url, { headers: ghHeaders(token), cache: 'no-store' });
      if (res.status === 401) {
        throw new Error('Token GitHub tarafından reddedildi (401 Bad credentials). Token yanlış kopyalanmış, süresi dolmuş veya iptal edilmiş olabilir. Yeni bir token oluşturup ✕ ile temizleyerek yapıştırın.');
      }
      if (res.status === 404) {
        throw new Error(`"${owner}/${repo}" bulunamadı (404). Token ayarlarında "Only select repositories" altında bu repo seçili olmalı.`);
      }
      if (!res.ok) {
        throw new Error(`GitHub bağlantı hatası (${res.status}).`);
      }
      const data = await res.json();
      const canPush = Boolean(data.permissions && data.permissions.push);
      return {
        fullName: data.full_name,
        defaultBranch: data.default_branch,
        canPush
      };
    }
  };

  /* ---------- Full-Content AES-256-GCM Vault (Entrance Gate) ---------- */
  let cachedVaultKey = null;

  const YdsVault = {
    isVaultMode() {
      return Boolean(global.YDS_VAULT && global.YDS_VAULT.canary && global.YDS_VAULT.salt);
    },

    isUnlocked() {
      return !this.isVaultMode() || Boolean(cachedVaultKey);
    },

    lock() {
      cachedVaultKey = null;
    },

    async unlock(passphrase) {
      if (!this.isVaultMode()) return true;
      if (!hasWebCrypto()) {
        throw new Error('Şifre çözme yalnızca HTTPS (GitHub Pages) veya localhost üzerinde çalışır.');
      }
      const v = global.YDS_VAULT;
      const saltBytes = base64ToBytes(v.salt);
      const iter = Number(v.iterations) || PBKDF2_ITERATIONS;
      const key = await deriveAesKey(passphrase, saltBytes, iter);
      try {
        const iv = base64ToBytes(v.canary.iv);
        const ct = base64ToBytes(v.canary.ct);
        const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
        const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
        if (!parsed || parsed.ok !== 'yds-60-camp-v1') {
          throw new Error('Canary doğrulaması başarısız.');
        }
        cachedVaultKey = key;
        return true;
      } catch {
        cachedVaultKey = null;
        throw new Error('Giriş şifresi hatalı — içerikler çözülemedi.');
      }
    },

    async decryptBundle(name) {
      if (!cachedVaultKey) throw new Error('Kasa kilitli — önce giriş şifresini girin.');
      const bundles = global.YDS_ENC_BUNDLES || {};
      const payload = bundles[name];
      if (!payload || !payload.iv || !payload.ct) {
        throw new Error(`Şifreli paket bulunamadı: ${name}`);
      }
      const iv = base64ToBytes(payload.iv);
      const ct = base64ToBytes(payload.ct);
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cachedVaultKey, ct);
      return JSON.parse(new TextDecoder().decode(plainBuf));
    }
  };

  global.YdsCrypto = YdsCrypto;
  global.YdsVault = YdsVault;
  global.YdsGitSync = YdsGitSync;
})(window);
