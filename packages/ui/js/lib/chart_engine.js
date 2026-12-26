/**
 * Çizim motoru: Apache ECharts'ın yalnızca kullanılan parçaları (ADR-0040). Büyük olduğu için ayrı dosyadır;
 * sayfada grafik varsa istenir (components/chart.js).
 */
import { BarChart, BoxplotChart, CustomChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, SankeyChart, ScatterChart, SunburstChart, TreemapChart } from 'echarts/charts'
import { AriaComponent, CalendarComponent, DataZoomSliderComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'

use([
  BarChart, BoxplotChart, CustomChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, SankeyChart, ScatterChart, SunburstChart, TreemapChart,
  AriaComponent, CalendarComponent, DataZoomSliderComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent,
  CanvasRenderer, SVGRenderer,
])

export { init }
