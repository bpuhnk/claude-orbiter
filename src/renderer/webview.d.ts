declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement> & {
        src?: string
        preload?: string
        partition?: string
        allowpopups?: boolean
        nodeintegration?: boolean
        disablewebsecurity?: boolean
        webpreferences?: string
      },
      HTMLElement
    > & {
      ref?: React.Ref<Electron.WebviewTag>
    }
  }
}
