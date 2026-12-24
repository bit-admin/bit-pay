export interface Env {
  SHARES: DurableObjectNamespace;
  LIMITS: DurableObjectNamespace;
  /** 凭证的加密密钥；更换后，所有已保存的凭证立即失效 */
  SEAL_KEY: string;
  /** 可选的访问密钥 */
  ACCESS_KEY?: string;
}
