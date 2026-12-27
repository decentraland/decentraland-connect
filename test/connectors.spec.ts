import { ChainId } from '@dcl/schemas/dist/dapps/chain-id'
import { ProviderType } from '@dcl/schemas/dist/dapps/provider-type'
import { UserRejectedRequestError } from '@web3-react/injected-connector'
import * as configurationMethods from '../src/configuration'
import { FortmaticConnector, InjectedConnector, NetworkConnector, WalletLinkConnector } from '../src/connectors'
import { ErrorUnlockingWallet } from '../src/types'
import { getSendableProvider } from './utils'

describe('connectors', () => {
  const configuration = configurationMethods.getConfiguration()

  describe('InjectedConnector', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const browser = global as any

    afterAll(() => {
      delete browser.window
    })

    describe('#constructor', () => {
      it('should call super with the supplied chain id as supported chain ids', async () => {
        const chainId = ChainId.ETHEREUM_SEPOLIA
        const connector = new InjectedConnector(chainId)
        browser.window = { ethereum: getSendableProvider(chainId) }

        expect(connector.supportedChainIds).toEqual([chainId])
        await expect(connector.getChainId()).resolves.toBe(chainId)
      })
    })

    describe('when the wallet only exposes the standard request method', () => {
      let account: string
      let request: jest.Mock
      let on: jest.Mock
      let removeListener: jest.Mock
      let connector: InjectedConnector

      beforeEach(() => {
        jest.useFakeTimers()
        account = '0xdeadbeef'
        request = jest.fn().mockResolvedValue([account])
        on = jest.fn()
        removeListener = jest.fn()
        browser.window = { ethereum: { request, on, removeListener } }
        connector = new InjectedConnector(ChainId.ETHEREUM_SEPOLIA)
      })

      afterEach(() => {
        jest.useRealTimers()
      })

      it('should activate by requesting the accounts through it', async () => {
        await expect(connector.activate()).resolves.toEqual({ provider: browser.window.ethereum, account })
        expect(request).toHaveBeenCalledWith({ method: 'eth_requestAccounts' })
      })

      it('should resolve without an account if the wallet returns none', async () => {
        request.mockResolvedValueOnce([])
        await expect(connector.activate()).resolves.toEqual({ provider: browser.window.ethereum })
      })

      it('should reject with the error of the wallet and leave no listeners', async () => {
        const error = Object.assign(new Error('Already processing eth_requestAccounts'), { code: -32002 })
        request.mockRejectedValueOnce(error)
        await expect(connector.activate()).rejects.toBe(error)
        expect(on).not.toHaveBeenCalled()
      })

      it('should reject as the base connector does if the user rejects the request', async () => {
        request.mockRejectedValueOnce({ code: 4001, message: 'User denied account authorization' })
        await expect(connector.activate()).rejects.toBeInstanceOf(UserRejectedRequestError)
      })

      it('should leave no listeners if the wallet accepts after the unlock timeout', async () => {
        let accept: (accounts: string[]) => void = () => undefined
        request.mockReturnValueOnce(new Promise(resolve => (accept = resolve)))
        const activation = connector.activate()
        jest.advanceTimersByTime(60 * 1000)
        await expect(activation).rejects.toBeInstanceOf(ErrorUnlockingWallet)

        accept([account])
        await Promise.resolve()
        await Promise.resolve()

        expect(on).not.toHaveBeenCalled()
      })

      it('should remove on deactivation the same listeners it added on activation', async () => {
        await connector.activate()
        connector.deactivate()
        expect(on.mock.calls.map(([event]) => event)).toEqual(['chainChanged', 'accountsChanged', 'close', 'networkChanged'])
        expect(removeListener.mock.calls).toEqual(on.mock.calls)
      })

      it('should activate a wallet that does not support events', async () => {
        browser.window = { ethereum: { request } }
        await expect(connector.activate()).resolves.toEqual({ provider: browser.window.ethereum, account })
      })

      it('should get the connected account without prompting', async () => {
        await expect(connector.getAccount()).resolves.toBe(account)
        expect(request.mock.calls).toEqual([[{ method: 'eth_accounts' }]])
      })

      it('should get no account if none is connected', async () => {
        request.mockResolvedValueOnce([])
        await expect(connector.getAccount()).resolves.toBeNull()
      })
    })

    describe('when the wallet exposes the legacy enable method', () => {
      beforeEach(() => {
        jest.useFakeTimers()
      })

      afterEach(() => {
        jest.useRealTimers()
      })

      it('should keep activating through the legacy methods', async () => {
        const request = jest.fn()
        const send = jest.fn().mockResolvedValue({ result: ['0xdeadbeef'] })
        browser.window = { ethereum: { request, send, enable: jest.fn() } }

        const result = await new InjectedConnector(ChainId.ETHEREUM_SEPOLIA).activate()

        expect(result.account).toBe('0xdeadbeef')
        expect(send).toHaveBeenCalledWith('eth_requestAccounts')
        expect(request).not.toHaveBeenCalled()
      })
    })
  })

  describe('FortmaticConnector', () => {
    describe('#constructor', () => {
      it('should call super with the Fortmatic configuration for the supplied chain id', async () => {
        const chainId = ChainId.ETHEREUM_SEPOLIA
        const apiKey = 'test-api-key'

        const mockConfiguration = {
          ...configuration,
          [ProviderType.FORTMATIC]: {
            ...configuration[ProviderType.FORTMATIC],
            apiKeys: {
              ...configuration[ProviderType.FORTMATIC].apiKeys,
              [chainId]: apiKey
            }
          }
        }
        const configurationMock = jest.spyOn(configurationMethods, 'getConfiguration').mockReturnValue(mockConfiguration)

        const connector = new FortmaticConnector(chainId)

        expect(await connector.getChainId()).toBe(chainId)
        expect(await connector.getApiKey()).toBe(apiKey)

        configurationMock.mockRestore()
      })
    })
  })

  describe('NetworkConnector', () => {
    describe('#constructor', () => {
      it('should call super with the supplied chain id as default chain id', async () => {
        const chainId = ChainId.ETHEREUM_SEPOLIA
        const connector = new NetworkConnector(chainId)

        await expect(connector.getChainId()).resolves.toBe(chainId)
      })
    })
  })

  describe('WalletLinkConnector', () => {
    describe('#constructor', () => {
      it('should call super with the correct configuration', async () => {
        const chainId = ChainId.ETHEREUM_SEPOLIA
        const connector = new WalletLinkConnector(chainId)

        expect(connector.supportedChainIds).toEqual([chainId])
      })
    })
  })
})
