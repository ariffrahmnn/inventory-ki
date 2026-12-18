import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { SESSION_TIMEOUT_NOTICE_KEY } from "@/hooks/use-idle-timeout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Clock } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertUserSchema, registerUserSchema } from "@shared/schema";
import { Redirect } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Package, Users, FileBarChart } from "lucide-react";

export default function AuthPage() {
  const { user, loginMutation, registerMutation } = useAuth();
  const [sessionExpired, setSessionExpired] = useState(false);
  const [registerSuccessMessage, setRegisterSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem(SESSION_TIMEOUT_NOTICE_KEY) === "1") {
      setSessionExpired(true);
    }
  }, []);

  const loginForm = useForm({
    resolver: zodResolver(insertUserSchema.pick({ username: true, password: true })),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const registerForm = useForm({
    resolver: zodResolver(registerUserSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  if (user) {
    return <Redirect to="/" />;
  }

  return (
    <div className="min-h-screen grid grid-cols-2">
      {/* Form section */}
      <div className="flex items-center justify-center p-8 bg-background">
        <Card className="w-[400px]">
          <CardHeader>
            <CardTitle>Welcome to Inventory</CardTitle>
            <CardDescription>
              Manage your office inventory efficiently
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sessionExpired && (
              <Alert variant="destructive" className="mb-4">
                <Clock className="h-4 w-4" />
                <AlertDescription>
                  Your session has expired due to inactivity. Please log in again to continue.
                </AlertDescription>
              </Alert>
            )}
            {registerSuccessMessage && (
              <Alert className="mb-4 border-green-200 bg-green-50 text-green-800">
                <AlertDescription>{registerSuccessMessage}</AlertDescription>
              </Alert>
            )}
            <Tabs defaultValue="login">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Login</TabsTrigger>
                <TabsTrigger value="register">Register</TabsTrigger>
              </TabsList>

              <TabsContent value="login">
                <Form {...loginForm}>
                  <form
                    onSubmit={loginForm.handleSubmit((data) =>
                      loginMutation.mutate(data)
                    )}
                    className="space-y-4"
                  >
                    <FormField
                      control={loginForm.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Username</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={loginForm.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <Input type="password" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={loginMutation.isPending}
                    >
                      Login
                    </Button>
                  </form>
                </Form>
              </TabsContent>

              <TabsContent value="register">
                <Form {...registerForm}>
                  <form
                    onSubmit={registerForm.handleSubmit((data) =>
                      registerMutation.mutate(data, {
                        onSuccess: (res) => {
                          registerForm.reset();
                          setRegisterSuccessMessage(
                            res.message ||
                              "Registrasi berhasil! Akun Anda berstatus Nonaktif. Silakan tunggu Manager mengaktifkan akun Anda sebelum login.",
                          );
                        },
                      })
                    )}
                    className="space-y-4"
                  >
                    <FormField
                      control={registerForm.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Username</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={registerForm.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <Input type="password" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <p className="text-xs text-muted-foreground">
                      Akun baru otomatis terdaftar sebagai <strong>Karyawan</strong>.
                    </p>
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={registerMutation.isPending}
                    >
                      Register
                    </Button>
                  </form>
                </Form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>

      {/* Hero section */}
      <div className="bg-primary flex items-center justify-center p-8">
        <div className="max-w-lg text-primary-foreground">
          <h1 className="text-4xl font-bold mb-6">
            Office Inventory Management System
          </h1>
          <p className="text-lg mb-8">
            A comprehensive solution for managing office supplies, uniforms, and
            equipment with detailed tracking and reporting capabilities.
          </p>
          <ul className="space-y-4">
            <li className="flex items-center gap-2">
              <Package className="h-5 w-5" />
              Track inventory items and stock levels
            </li>
            <li className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Manage employee allocations
            </li>
            <li className="flex items-center gap-2">
              <FileBarChart className="h-5 w-5" />
              Generate detailed reports
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}