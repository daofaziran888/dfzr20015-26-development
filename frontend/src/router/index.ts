import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import SoilResampleView from '@/views/SoilResampleView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 土样补采办理（土壤检测手机端续办能力），下划线与连字符两个入口都指向专用办理页。
    { path: '/soil_resample', name: 'soil-resample', component: SoilResampleView },
    { path: '/soil-resample', redirect: '/soil_resample' },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
