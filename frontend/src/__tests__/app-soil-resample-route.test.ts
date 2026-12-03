/**
 * 应用级路由冒烟：/soil_resample 在完整 App 外壳（侧边导航 + RouterView）下
 * 能挂载土样补采办理页，且导航中存在入口。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import App from '@/App.vue'
import router from '@/router'
import { resetRows } from '@/data/local-store'
import { __resetSoilResampleForTest } from '@/api/soil-resample-service'

beforeEach(() => {
  __resetSoilResampleForTest()
  resetRows('task_assign')
})

describe('土样补采路由接入', () => {
  it('访问 /soil_resample 渲染专用办理页，导航含入口', async () => {
    await router.push('/soil_resample')
    await router.isReady()
    const wrapper = mount(App, { global: { plugins: [router] } })
    await nextTick()
    await nextTick()

    expect(wrapper.find('[data-testid="soil-resample-page"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/soil_resample"]').exists()).toBe(true)
    expect(wrapper.findAll('.nav-item')).toHaveLength(20)
    expect(wrapper.text()).toContain('土样补采办理')
  })

  it('连字符入口 /soil-resample 重定向到 /soil_resample', async () => {
    await router.push('/soil-resample')
    await router.isReady()
    expect(router.currentRoute.value.path).toBe('/soil_resample')
  })
})
