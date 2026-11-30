import "react"

declare module "react" {
  interface Attributes {
    asChild?: boolean
  }
}