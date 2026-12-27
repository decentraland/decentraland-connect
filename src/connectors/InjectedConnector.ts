import { InjectedConnector as BaseInjectedConnector, UserRejectedRequestError } from '@web3-react/injected-connector'
import { ConnectorUpdate } from '@web3-react/types'
import { ChainId } from '@dcl/schemas/dist/dapps/chain-id'
import { ErrorUnlockingWallet } from '../types'

const UNLOCK_WALLET_TIMEOUT = 60 * 1000 // 60 seconds

type Listener = (...args: unknown[]) => void

type StandardProvider = {
  request: (args: { method: string }) => Promise<unknown>
  on?: (event: string, listener: Listener) => unknown
}

// The base class keeps its event handlers private, and its deactivate() removes these same references.
type BaseHandlers = Record<'handleChainChanged' | 'handleAccountsChanged' | 'handleClose' | 'handleNetworkChanged', Listener>

/**
 * Returns the injected provider when it only supports EIP-1193's `request`. The base class relies on the
 * legacy `send` and `enable` methods: without them it hides the wallet's real error and fails with
 * "window.ethereum.enable is not a function".
 */
function getStandardOnlyProvider(): StandardProvider | undefined {
  const ethereum = window.ethereum as (Partial<StandardProvider> & { enable?: unknown }) | undefined
  return typeof ethereum?.request === 'function' && typeof ethereum.enable !== 'function' ? (ethereum as StandardProvider) : undefined
}

export class InjectedConnector extends BaseInjectedConnector {
  constructor(chainId: ChainId) {
    super({
      supportedChainIds: [chainId]
    })
  }

  async activate(): Promise<ConnectorUpdate> {
    let hasTimedOut = false
    // Set a timeout to reject the promise if the wallet is not unlocked
    const timeoutPromise = new Promise<ConnectorUpdate>((_, reject) => {
      setTimeout(() => {
        hasTimedOut = true
        reject(new ErrorUnlockingWallet())
      }, UNLOCK_WALLET_TIMEOUT)
    })

    const standardProvider = getStandardOnlyProvider()
    const activatePromise = standardProvider ? this.activateStandardProvider(standardProvider, () => hasTimedOut) : super.activate()

    return Promise.race([activatePromise, timeoutPromise])
  }

  async getAccount(): Promise<null | string> {
    const standardProvider = getStandardOnlyProvider()
    if (!standardProvider) {
      return super.getAccount()
    }

    const accounts = (await standardProvider.request({ method: 'eth_accounts' })) as string[] | undefined
    return accounts?.[0] ?? null
  }

  private async activateStandardProvider(provider: StandardProvider, hasTimedOut: () => boolean): Promise<ConnectorUpdate> {
    let accounts: string[] | undefined
    try {
      accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[] | undefined
    } catch (error) {
      // Same error the base class throws when the user rejects the request
      throw (error as { code?: unknown } | undefined)?.code === 4001 ? new UserRejectedRequestError() : error
    }
    const account = accounts?.[0]

    // An approval that arrives after the timeout must not leave listeners on a connector nobody will deactivate
    if (!hasTimedOut() && typeof provider.on === 'function') {
      const handlers = this as BaseHandlers
      provider.on('chainChanged', handlers.handleChainChanged)
      provider.on('accountsChanged', handlers.handleAccountsChanged)
      provider.on('close', handlers.handleClose)
      provider.on('networkChanged', handlers.handleNetworkChanged)
    }

    return { provider, ...(account ? { account } : {}) }
  }
}
